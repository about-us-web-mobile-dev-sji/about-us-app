-- Remet en cohérence une invitation d'école passée à la main en ACCEPTED,
-- en la laissant ACCEPTED. Version SQL de src/scripts/repair-accepted-invitation.ts,
-- à coller dans l'éditeur SQL de Supabase.
--
-- Ce que l'API fait à l'acceptation et qu'un UPDATE manuel ne fait pas :
--   1. créer ou réactiver l'adhésion (school.school_memberships) ;
--   2. remplir accepted_by / accepted_at sur l'invitation ;
--   3. ajouter l'entrée « invitation.accepted » au journal d'audit chaîné
--      (event.event_logs), avec le même calcul de hachage que AuditChain.
-- La notification « membre arrivé » à l'invitant n'est pas recréée.
--
-- Tout se fait dans un seul bloc : au moindre refus, rien n'est écrit.
-- Par défaut c'est une SIMULATION : le bloc s'arrête sur un message qui
-- décrit le plan, et tout est annulé. Passer v_apply à true pour écrire.
-- Demande PostgreSQL 11 ou plus (fonction sha256), ce qui est le cas de Supabase.

DO $$
DECLARE
  v_email  text    := 'admin@ronetz.com';  -- adresse invitée
  v_apply  boolean := false;               -- true pour écrire

  inv      record;
  sch      record;
  usr      record;
  mem      record;
  other_admin record;
  v_found  boolean := false;
  v_now_ms bigint;
  v_plan   text := '';
  v_step   text;
  v_role   text;
  v_id     uuid;
  v_at     timestamptz;
  v_msg    text;
  v_prev_seq  bigint;
  v_prev_hash text;
  v_seq    bigint;
  v_content text;
BEGIN
  v_now_ms := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;

  FOR inv IN
    SELECT * FROM school.school_invitations
     WHERE lower(email) = lower(trim(v_email))
       AND status = 'ACCEPTED' AND accepted_by IS NULL
     ORDER BY created_at DESC
     FOR UPDATE
  LOOP
    v_found := true;

    SELECT id, email, status INTO usr
      FROM "user".users WHERE lower(email) = lower(inv.email);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Aucun compte pour % : rien n''a été écrit. La connexion Google ne crée un compte que pour une adresse qui a une invitation EN ATTENTE ; tant que celle-ci reste ACCEPTED, la personne ne peut pas s''inscrire. Annuler l''invitation et en renvoyer une depuis l''application.', inv.email;
    END IF;

    -- Mêmes refus que AcceptSchoolInvitation.
    SELECT id, name, status, allowed_domains INTO sch
      FROM school.schools WHERE id = inv.school_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'École % introuvable.', inv.school_id;
    END IF;
    IF sch.status::text = 'BLOCKED' THEN
      RAISE EXCEPTION 'L''école « % » est bloquée : une invitation n''y est pas acceptée.', sch.name;
    END IF;
    IF jsonb_array_length(sch.allowed_domains) > 0
       AND NOT sch.allowed_domains ? split_part(lower(trim(usr.email)), '@', 2) THEN
      RAISE EXCEPTION 'Le domaine de % n''est pas autorisé par l''école (%).', usr.email, sch.allowed_domains;
    END IF;
    IF inv.role::text = 'ADMIN' THEN
      SELECT user_id INTO other_admin FROM school.school_memberships
       WHERE school_id = inv.school_id AND role::text = 'ADMIN'
         AND status::text <> 'REVOKED' AND user_id::text <> usr.id
       LIMIT 1;
      IF FOUND THEN
        RAISE EXCEPTION 'L''école a déjà un autre administrateur (utilisateur %).', other_admin.user_id;
      END IF;
    END IF;

    -- 1. Adhésion.
    SELECT id, role::text AS role, status::text AS status INTO mem
      FROM school.school_memberships
     WHERE school_id = inv.school_id AND user_id::text = usr.id
     FOR UPDATE;
    IF NOT FOUND THEN
      INSERT INTO school.school_memberships
        (id, school_id, user_id, role, status, granted_by, granted_at, revoked_at, revoked_by)
      VALUES (gen_random_uuid(), inv.school_id, usr.id::uuid, inv.role, 'ACTIVE',
              inv.invited_by, v_now_ms, NULL, NULL);
      v_step := format('adhésion créée (ACTIVE, %s)', inv.role);
    ELSE
      IF mem.status = 'REVOKED' THEN
        RAISE EXCEPTION 'L''adhésion de % à l''école a été révoquée : l''API refuserait aussi l''acceptation.', usr.email;
      END IF;
      IF inv.role::text <> 'ADMIN' AND mem.status = 'SUSPENDED' THEN
        RAISE EXCEPTION 'L''adhésion de % est suspendue : une invitation de membre ne lève pas une suspension.', usr.email;
      END IF;
      v_role := CASE WHEN inv.role::text = 'ADMIN' THEN 'ADMIN' ELSE mem.role END;
      UPDATE school.school_memberships
         SET status = 'ACTIVE', role = v_role::school.school_role
       WHERE id = mem.id;
      v_step := format('adhésion %s : %s/%s -> ACTIVE/%s', mem.id, mem.status, mem.role, v_role);
    END IF;

    -- 2. Invitation (garde accepted_at s'il a été rempli à la main).
    UPDATE school.school_invitations
       SET accepted_by = usr.id::uuid, accepted_at = coalesce(inv.accepted_at, v_now_ms)
     WHERE id = inv.id;

    -- 3. Journal d'audit, comme InvitationAcceptedListener + AuditChain.seal.
    PERFORM pg_advisory_xact_lock(hashtext('event.event_logs.chain'));
    v_prev_seq := NULL; v_prev_hash := NULL;
    SELECT sequence, hash INTO v_prev_seq, v_prev_hash
      FROM event.event_logs
     WHERE sequence IS NOT NULL
     ORDER BY sequence DESC LIMIT 1;
    IF v_prev_seq IS NULL OR v_prev_hash IS NULL THEN
      v_prev_seq := 0; v_prev_hash := NULL;
    END IF;
    v_seq := v_prev_seq + 1;

    v_id  := gen_random_uuid();
    v_at  := date_trunc('milliseconds', clock_timestamp()); -- précision d'une Date JS
    v_msg := format('L''invitation pour l''école "%s" a été acceptée.', sch.name);

    -- JSON canonique (clés triées, sans espaces), identique à canonical() côté Node.
    v_content := '{'
      || '"actorId":null'
      || ',"entityId":' || to_json(inv.school_id::text)::text
      || ',"entityType":"school"'
      || ',"id":' || to_json(v_id::text)::text
      || ',"message":' || to_json(v_msg)::text
      || ',"name":"invitation.accepted"'
      || ',"occurredAt":' || to_json(to_char(v_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text
      || ',"payload":{'
           || '"adminUserId":' || to_json(usr.id::text)::text
           || ',"inviterId":' || to_json(inv.invited_by::text)::text
           || ',"schoolName":' || to_json(sch.name::text)::text
      || '}'
      || ',"previousHash":' || coalesce(to_json(v_prev_hash)::text, 'null')
      || ',"sequence":' || v_seq::text
      || '}';

    INSERT INTO event.event_logs
      (id, name, message, "entityType", "entityId", "actorId", payload,
       "occurredAt", sequence, "previousHash", hash)
    VALUES (v_id, 'invitation.accepted', v_msg, 'school', inv.school_id::text, NULL,
            jsonb_build_object('inviterId', inv.invited_by::text,
                               'schoolName', sch.name::text,
                               'adminUserId', usr.id::text),
            v_at, v_seq, v_prev_hash,
            encode(sha256(convert_to(v_content, 'UTF8')), 'hex'));

    v_plan := v_plan || format(E'\n- invitation %s (%s) : %s ; accepted_by = %s ; journal n° %s',
                               inv.id, inv.email, v_step, usr.id, v_seq);
  END LOOP;

  IF NOT v_found THEN
    RAISE NOTICE 'Aucune invitation ACCEPTED sans accepted_by pour % : rien à réparer.', v_email;
    RETURN;
  END IF;

  IF NOT v_apply THEN
    RAISE EXCEPTION 'SIMULATION, rien n''a été écrit. Avec v_apply := true, le bloc ferait :%', v_plan;
  END IF;
  RAISE NOTICE 'Réparé :%', v_plan;
END $$;
