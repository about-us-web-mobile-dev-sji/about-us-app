export const SCHOOL_CREATED = 'school.created';

export class SchoolCreatedEvent {
  constructor(
    public readonly schoolId: string,
    public readonly schoolName: string,
  ) {}
}
