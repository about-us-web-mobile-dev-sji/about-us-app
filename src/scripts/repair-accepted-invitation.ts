/**
 * Remet en cohérence une invitation d'école passée à la main en ACCEPTED.
 *
 * Quand une invitation est acceptée par l'API (AcceptSchoolInvitation), le
 * backend écrit aussi :
 *   1. l'adhésion à l'école (school.school_memberships), créée ou réactivée ;
 *   2. accepted_by et accepted_at sur l'invitation ;
 *   3. l'événement `invitation.accepted` : entrée du journal d'audit chaîné
 *      (event.event_logs) et notification « membre arrivé » à l'invitant.
 * Un UPDATE manuel du statut ne fait rien de cela. Ce script refait 1 et 2
 * dans une transaction, puis 3 avec les services de l'application (la chaîne
 * de hachage du journal ne peut pas être écrite en SQL brut).
 *
 * L'invitation reste ACCEPTED. Les règles de l'acceptation normale sont
 * vérifiées avant toute écriture (école bloquée, domaine refusé, autre
 * administrateur, adhésion révoquée ou suspendue).
 *
 * Si aucun compte n'existe pour l'adresse invitée, le script n'écrit rien :
 * une adhésion a besoin d'un compte, et la connexion Google ne crée un compte
 * que pour une adresse qui a une invitation EN ATTENTE. Voir le message affiché.
 *
 * Usage (mêmes variables d'environnement que l'API, même version que celle
 * déployée, car le démarrage applique les migrations) :
 *   npm run build
 *   node dist/scripts/repair-accepted-invitation.js --email invite@ecole.cm            # simulation
 *   node dist/scripts/repair-accepted-invitation.js --email invite@ecole.cm --apply    # écriture
 * Options :
 *   --email <adresse>        adresse invitée (ou --invitation-id <uuid>)
 *   --invitation-id <uuid>   une invitation précise
 *   --apply                  écrit ; sans cette option, affiche seulement le plan
 *   --notify                 émet aussi la notification (et l'e-mail) à l'invitant ;
 *                            sans elle, seule l'entrée du journal d'audit est écrite
 */
import { randomUUID } from 'node:crypto';
import type { UUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, type EntityManager } from 'typeorm';
import { AppModule } from '../app.module.js';
import { EventLogService } from '../modules/event/application/services/event-log.service.js';
import { InvitationAcceptedEvent } from '../modules/school/application/events/invitation-accepted.event.js';

interface Options {
  email: string | null;
  invitationId: string | null;
  apply: boolean;
  notify: boolean;
}

interface InvitationRow {
  id: string;
  school_id: string;
  email: string;
  role: 'ADMIN' | 'MEMBER';
  status: string;
  invited_by: string;
  accepted_at: string | null;
  accepted_by: string | null;
}

interface SchoolRow {
  id: string;
  name: string;
  status: string;
  allowed_domains: string[] | null;
}

interface UserRow {
  id: string;
  email: string;
  status: string;
}

interface MembershipRow {
  id: string;
  user_id: string;
  role: 'ADMIN' | 'MEMBER';
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED' | 'REVOKED';
}

type Plan =
  | { kind: 'create' }
  | { kind: 'update'; membership: MembershipRow; role: 'ADMIN' | 'MEMBER' };

class Refusal extends Error {}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    email: null,
    invitationId: null,
    apply: false,
    notify: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--apply') options.apply = true;
    else if (arg === '--notify') options.notify = true;
    else if (arg === '--email')
      options.email = argv[++i]?.trim().toLowerCase() || null;
    else if (arg === '--invitation-id')
      options.invitationId = argv[++i]?.trim() || null;
    else throw new Refusal(`Option inconnue : ${arg}`);
  }
  if (!options.email && !options.invitationId) {
    throw new Refusal('Indiquer --email <adresse> ou --invitation-id <uuid>.');
  }
  return options;
}

async function findInvitations(
  db: EntityManager,
  options: Options,
): Promise<InvitationRow[]> {
  return db.query(
    `SELECT id, school_id, email, role, status, invited_by, accepted_at, accepted_by
       FROM school.school_invitations
      WHERE ($1::text IS NULL OR lower(email) = $1)
        AND ($2::uuid IS NULL OR id = $2::uuid)
      ORDER BY created_at DESC`,
    [options.email, options.invitationId],
  );
}

/** Mêmes refus que AcceptSchoolInvitation, dans le même ordre. */
async function planFor(
  db: EntityManager,
  invitation: InvitationRow,
  school: SchoolRow | null,
  user: UserRow,
): Promise<Plan> {
  if (!school) throw new Refusal(`École ${invitation.school_id} introuvable.`);
  if (school.status === 'BLOCKED') {
    throw new Refusal(
      `L'école « ${school.name} » est bloquée : une invitation n'y est pas acceptée.`,
    );
  }
  const domains = school.allowed_domains ?? [];
  const domain = user.email.trim().toLowerCase().split('@').pop() ?? '';
  if (domains.length > 0 && !domains.includes(domain)) {
    throw new Refusal(
      `Le domaine « ${domain} » n'est pas autorisé par l'école (${domains.join(', ')}).`,
    );
  }

  const memberships: MembershipRow[] = await db.query(
    `SELECT id, user_id, role, status FROM school.school_memberships WHERE school_id = $1`,
    [invitation.school_id],
  );
  const invitedAsAdmin = invitation.role === 'ADMIN';
  if (invitedAsAdmin) {
    const otherAdmin = memberships.find(
      (m) =>
        m.role === 'ADMIN' && m.status !== 'REVOKED' && m.user_id !== user.id,
    );
    if (otherAdmin) {
      throw new Refusal(
        `L'école a déjà un autre administrateur (utilisateur ${otherAdmin.user_id}).`,
      );
    }
  }

  const existing = memberships.find((m) => m.user_id === user.id);
  if (!existing) return { kind: 'create' };
  if (existing.status === 'REVOKED') {
    throw new Refusal(
      "L'adhésion de ce compte à l'école a été révoquée : l'API refuserait aussi l'acceptation.",
    );
  }
  if (!invitedAsAdmin && existing.status === 'SUSPENDED') {
    throw new Refusal(
      "L'adhésion de ce compte est suspendue : une invitation de membre ne lève pas une suspension.",
    );
  }
  return {
    kind: 'update',
    membership: existing,
    role: invitedAsAdmin ? 'ADMIN' : existing.role,
  };
}

function describe(plan: Plan, invitation: InvitationRow): string {
  if (plan.kind === 'create') {
    return `créer l'adhésion ACTIVE, rôle ${invitation.role}, accordée par ${invitation.invited_by}`;
  }
  const m = plan.membership;
  const changes = [
    m.status !== 'ACTIVE' ? `statut ${m.status} -> ACTIVE` : null,
    m.role !== plan.role ? `rôle ${m.role} -> ${plan.role}` : null,
  ].filter(Boolean);
  return changes.length > 0
    ? `mettre à jour l'adhésion ${m.id} : ${changes.join(', ')}`
    : `adhésion ${m.id} déjà ACTIVE, rôle ${m.role} : rien à changer`;
}

async function repair(
  dataSource: DataSource,
  invitation: InvitationRow,
  user: UserRow,
): Promise<{ acceptedAt: Date }> {
  return dataSource.transaction(async (db) => {
    // Verrou et nouvelle lecture : rien n'a changé depuis le plan ?
    const [locked]: InvitationRow[] = await db.query(
      `SELECT id, school_id, email, role, status, invited_by, accepted_at, accepted_by
         FROM school.school_invitations WHERE id = $1 FOR UPDATE`,
      [invitation.id],
    );
    if (!locked || locked.status !== 'ACCEPTED' || locked.accepted_by) {
      throw new Refusal(
        "L'invitation a changé pendant l'exécution ; relancer le script.",
      );
    }
    const [school]: SchoolRow[] = await db.query(
      `SELECT id, name, status, allowed_domains FROM school.schools WHERE id = $1`,
      [locked.school_id],
    );
    const plan = await planFor(db, locked, school ?? null, user);
    const now = Date.now();

    if (plan.kind === 'create') {
      await db.query(
        `INSERT INTO school.school_memberships
           (id, school_id, user_id, role, status, granted_by, granted_at, revoked_at, revoked_by)
         VALUES ($1, $2, $3, $4, 'ACTIVE', $5, $6, NULL, NULL)`,
        [
          randomUUID(),
          locked.school_id,
          user.id,
          locked.role,
          locked.invited_by,
          now,
        ],
      );
    } else {
      await db.query(
        `UPDATE school.school_memberships SET status = 'ACTIVE', role = $2 WHERE id = $1`,
        [plan.membership.id, plan.role],
      );
    }

    // Garde l'heure d'acceptation si elle a déjà été remplie à la main.
    const acceptedAt = locked.accepted_at ? Number(locked.accepted_at) : now;
    await db.query(
      `UPDATE school.school_invitations SET accepted_by = $2, accepted_at = $3 WHERE id = $1`,
      [locked.id, user.id, acceptedAt],
    );
    return { acceptedAt: new Date(acceptedAt) };
  });
}

function printNoAccount(invitation: InvitationRow): void {
  console.log(
    [
      `Aucun compte pour ${invitation.email} : rien n'a été écrit.`,
      "Une adhésion a besoin d'un compte, et la connexion Google ne crée un compte que pour une",
      'adresse qui a une invitation EN ATTENTE et non expirée. Tant que celle-ci reste ACCEPTED,',
      "cette personne ne peut pas s'inscrire. Deux sorties :",
      "  - annuler cette invitation (status = 'CANCELLED') et en envoyer une nouvelle depuis l'application ;",
      "  - ou remettre status = 'PENDING' (avec expires_at dans le futur) et renvoyer l'invitation,",
      "    puis la laisser accepter par le lien : l'API fera alors toutes les écritures.",
    ].join('\n'),
  );
}

async function main(): Promise<number> {
  const options = parseArgs(process.argv.slice(2));
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const dataSource = app.get(DataSource);
    const db = dataSource.manager;

    const invitations = await findInvitations(db, options);
    if (invitations.length === 0) {
      console.log('Aucune invitation ne correspond.');
      return 1;
    }
    const broken = invitations.filter(
      (i) => i.status === 'ACCEPTED' && !i.accepted_by,
    );
    for (const other of invitations.filter((i) => !broken.includes(i))) {
      console.log(
        `Ignorée : invitation ${other.id} (${other.email}), statut ${other.status}` +
          (other.accepted_by ? `, déjà acceptée par ${other.accepted_by}` : ''),
      );
    }
    if (broken.length === 0) {
      console.log(
        'Aucune invitation ACCEPTED sans accepted_by : rien à réparer.',
      );
      return 0;
    }

    let exitCode = 0;
    for (const invitation of broken) {
      console.log(
        `\nInvitation ${invitation.id} : ${invitation.email}, rôle ${invitation.role}, école ${invitation.school_id}`,
      );

      const [user]: UserRow[] = await db.query(
        `SELECT id, email, status FROM "user".users WHERE lower(email) = lower($1)`,
        [invitation.email],
      );
      if (!user) {
        printNoAccount(invitation);
        exitCode = 2;
        continue;
      }
      if (user.status !== 'ACTIVE') {
        console.log(
          `Attention : le compte ${user.id} est ${user.status}, il ne pourra pas se connecter.`,
        );
      }

      const [school]: SchoolRow[] = await db.query(
        `SELECT id, name, status, allowed_domains FROM school.schools WHERE id = $1`,
        [invitation.school_id],
      );
      let plan: Plan;
      try {
        plan = await planFor(db, invitation, school ?? null, user);
      } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        console.log(`Refusé : ${error.message} Rien n'a été écrit.`);
        exitCode = 2;
        continue;
      }

      console.log(
        `Compte ${user.id} (${user.email}), école « ${school.name} ».`,
      );
      console.log(
        `Plan : ${describe(plan, invitation)} ; accepted_by = ${user.id} ; journal d'audit` +
          (options.notify
            ? " et notification à l'invitant."
            : ' (sans notification, ajouter --notify).'),
      );
      if (!options.apply) {
        console.log('Simulation : relancer avec --apply pour écrire.');
        continue;
      }

      const { acceptedAt } = await repair(dataSource, invitation, user);
      const event = new InvitationAcceptedEvent(
        invitation.invited_by,
        invitation.school_id,
        school.name,
        user.id,
        acceptedAt,
      );
      if (options.notify) {
        // Les mêmes écouteurs que l'acceptation par l'API : journal et notification.
        await app.get(EventEmitter2).emitAsync('invitation.accepted', event);
      } else {
        await app.get(EventLogService).record({
          name: 'invitation.accepted',
          message: `L'invitation pour l'école "${school.name}" a été acceptée.`,
          entityType: 'school',
          entityId: invitation.school_id as UUID,
          payload: {
            inviterId: event.inviterId,
            schoolName: event.schoolName,
            adminUserId: event.adminUserId,
            repairedBy: 'scripts/repair-accepted-invitation',
          },
        });
      }
      console.log('Réparé.');
    }
    return exitCode;
  } finally {
    await app.close();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Refusal ? error.message : error);
    process.exit(error instanceof Refusal ? 2 : 1);
  },
);
