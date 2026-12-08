import { isReferenceAccount,isBrowserTestAccount } from '../accounts/RecordProvenance';

export class MembershipValidationError extends Error {
  constructor(message: string, public status: 404 | 422 = 422) { super(message); }
}

type Contact = { id: string; loanId: string; isActive: boolean; isVerified: boolean; isPrimary: boolean };
type Account = { id: string; dpd: number; isSeeded: boolean; batchId: string | null; scenarioType: string | null;recordPurpose?:string };

/** Resolve the exact stored contact, including reactivation of an old membership. */
export function resolveMembershipContact(
  loan: Account,
  campaign: { name: string; dpdMin: number; dpdMax: number;recordPurpose?:string;requireVerifiedContact?:boolean },
  contacts: Contact[],
  explicitPhoneId?: unknown,
  previousPhoneId?: string | null,
) {
  if (isReferenceAccount(loan)&&!isBrowserTestAccount(loan)) throw new MembershipValidationError('REFERENCE_ACCOUNT: Reference records cannot be enrolled for operational contact.');
  if(isBrowserTestAccount(loan)!==(campaign.recordPurpose==='browser_test'))throw new MembershipValidationError('Browser-test accounts and servicing accounts must use campaigns of the same purpose.');
  if (loan.dpd < campaign.dpdMin || loan.dpd > campaign.dpdMax) throw new MembershipValidationError('Borrower is outside campaign DPD range.');
  const verifiedOnly = campaign.requireVerifiedContact||/verified contacts/i.test(campaign.name);
  const valid = contacts.filter(p => p.loanId === loan.id && p.isActive && (!verifiedOnly || p.isVerified === true));
  // An explicit invalid choice is an error, not permission to silently choose another person.
  if (explicitPhoneId !== undefined) {
    const selected = valid.find(p => p.id === explicitPhoneId);
    if (!selected) throw new MembershipValidationError(verifiedOnly
      ? 'Selected contact must belong to this account, be active, and be genuinely team-verified.'
      : 'Selected contact must be active and belong to this account.');
    return selected.id;
  }
  // Historical choices are retained only while they still satisfy the current category.
  const selected = valid.find(p => p.id === previousPhoneId) || valid.find(p => p.isPrimary) || valid[0];
  if (!selected) throw new MembershipValidationError(verifiedOnly
    ? 'Verified Contacts requires a genuinely team-verified active contact.'
    : 'An active contact belonging to this account is required.');
  return selected.id;
}
