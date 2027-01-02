import { describe, expect, it } from 'vitest';
import { InvalidSchoolException } from '../exceptions/invalid-school.exception.js';
import { School } from './school.entity.js';

const school = () => School.create({ name: 'Lycée Essos', createdBy: 'root' });

describe('School — domaines Google autorisés (§4.6)', () => {
  it('accepte tout compte tant qu’aucun domaine n’est défini', () => {
    expect(school().acceptsEmail('eleve@gmail.com')).toBe(true);
  });

  it('normalise la liste et limite les comptes aux domaines autorisés', () => {
    const s = school();
    s.updateDetails({ allowedDomains: [' @Lycee-Essos.CM ', 'lycee-essos.cm', 'staff.lycee-essos.cm'] });

    expect(s.allowedDomains).toEqual(['lycee-essos.cm', 'staff.lycee-essos.cm']);
    expect(s.acceptsEmail('Prof@Lycee-Essos.cm')).toBe(true);
    expect(s.acceptsEmail('eleve@gmail.com')).toBe(false);
    expect(s.acceptsEmail('x@evil-lycee-essos.cm')).toBe(false);
  });

  it('refuse un domaine invalide', () => {
    expect(() => school().updateDetails({ allowedDomains: ['pas un domaine'] })).toThrow(InvalidSchoolException);
  });

  it('retire la restriction avec une liste vide', () => {
    const s = school();
    s.updateDetails({ allowedDomains: ['lycee-essos.cm'] });
    s.updateDetails({ allowedDomains: [] });

    expect(s.acceptsEmail('eleve@gmail.com')).toBe(true);
  });
});
