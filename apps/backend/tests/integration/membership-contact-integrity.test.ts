import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { app } from '../../src/index';
import { db } from '../../src/db/client';
import { borrowers, campaignMembers, campaignMembershipAudit, campaigns, loans, phoneNumbers } from '../../src/db/schema';
import { eq, inArray } from 'drizzle-orm';
import { assertDisposableTestDatabase } from '../test-cleanup';

const suffix = crypto.randomUUID();
let campaign: typeof campaigns.$inferSelect;
let accounts: (typeof loans.$inferSelect)[] = [];
let primary: typeof phoneNumbers.$inferSelect, secondary: typeof phoneNumbers.$inferSelect, foreign: typeof phoneNumbers.$inferSelect, inactive: typeof phoneNumbers.$inferSelect;
const request = (path: string, method: string, body: unknown) => app.request(new Request(`http://localhost/api/v1${path}`, {
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}));
const post = (body: unknown) => request(`/campaigns/${campaign.id}/members`, 'POST', body);
const patch = (memberId: string, body: unknown) => request(`/campaigns/${campaign.id}/members/${memberId}`, 'PATCH', body);
const stored = () => db.query.campaignMembers.findMany({ where: (m, { eq }) => eq(m.campaignId, campaign.id) });
const audits = () => db.query.campaignMembershipAudit.findMany({ where: (a, { eq }) => eq(a.campaignId, campaign.id) });
const paused = async (phoneId: string) => (await db.insert(campaignMembers).values({ campaignId: campaign.id, loanId: accounts[0].id, selectedPhoneNumberId: phoneId, status: 'paused' }).returning())[0];

beforeAll(async () => {
  assertDisposableTestDatabase();
  [campaign] = await db.insert(campaigns).values({ name: `Verified Contacts integrity ${suffix}`, dpdMin: 1, dpdMax: 30, status: 'ready' }).returning();
  for (let i = 0; i < 2; i++) {
    const [loan] = await db.insert(loans).values({ loanNumber: `MEMBERSHIP-ISOLATED-${suffix}-${i}`, dpd: 14, delinquencyBucket: '1-30', pastDueAmount: '20', totalToCure: '20' }).returning();
    accounts.push(loan);
    const [person] = await db.insert(borrowers).values({ loanId: loan.id, firstName: 'Isolated', lastName: `MembershipFixture${i}` }).returning();
    const numbers = await db.insert(phoneNumbers).values(i === 0 ? [
      { loanId: loan.id, borrowerId: person.id, phoneE164: '+15555550201', isPrimary: true, isVerified: false },
      { loanId: loan.id, borrowerId: person.id, phoneE164: '+15555550202', isPrimary: false, isVerified: true },
      { loanId: loan.id, borrowerId: person.id, phoneE164: '+15555550203', isActive: false, isVerified: true },
    ] : [{ loanId: loan.id, borrowerId: person.id, phoneE164: '+15555550204', isPrimary: true, isVerified: true }]).returning();
    if (i === 0) [primary, secondary, inactive] = numbers; else [foreign] = numbers;
  }
});

beforeEach(async () => {
  await db.delete(campaignMembershipAudit).where(eq(campaignMembershipAudit.campaignId, campaign.id));
  await db.delete(campaignMembers).where(eq(campaignMembers.campaignId, campaign.id));
  await db.update(loans).set({ isSeeded: false }).where(inArray(loans.id, accounts.map(a => a.id)));
  await db.update(phoneNumbers).set({ isVerified: true, isActive: true }).where(eq(phoneNumbers.id, secondary.id));
});

afterAll(async () => {
  if (!campaign) return;
  await db.delete(campaignMembershipAudit).where(eq(campaignMembershipAudit.campaignId, campaign.id));
  await db.delete(campaignMembers).where(eq(campaignMembers.campaignId, campaign.id));
  const ids = accounts.map(a => a.id);
  if (ids.length) {
    await db.delete(phoneNumbers).where(inArray(phoneNumbers.loanId, ids));
    await db.delete(borrowers).where(inArray(borrowers.loanId, ids));
    await db.delete(loans).where(inArray(loans.id, ids));
  }
  await db.delete(campaigns).where(eq(campaigns.id, campaign.id));
});

test('new Verified Contacts enrollment selects the verified secondary instead of unverified primary', async () => {
  const res = await post({ loanId: accounts[0].id });
  expect(res.status).toBe(201);
  expect((await res.json()).selectedPhoneNumberId).toBe(secondary.id);
  expect((await audits())[0].details).toMatchObject({ selectedPhoneNumberId: secondary.id });
});

test('reactivation replaces an unverified historical choice and audits the actual old/new number', async () => {
  const member = await paused(primary.id);
  const res = await post({ loanId: accounts[0].id });
  expect(res.status).toBe(201);
  const saved = await res.json();
  expect(saved.id).toBe(member.id);
  expect(saved.selectedPhoneNumberId).toBe(secondary.id);
  expect((await audits())[0]).toMatchObject({ action: 'reactivated', previousStatus: 'paused', newStatus: 'active', details: { previousPhoneNumberId: primary.id, selectedPhoneNumberId: secondary.id } });
  expect((await db.query.phoneNumbers.findFirst({ where: (p, { eq }) => eq(p.id, primary.id) }))?.isVerified).toBe(false);
});

test('reactivation cannot retain a foreign-account historical number', async () => {
  await paused(foreign.id);
  expect((await post({ loanId: accounts[0].id })).status).toBe(201);
  expect((await stored())[0].selectedPhoneNumberId).toBe(secondary.id);
});

test('reactivation cannot retain an inactive historical number', async () => {
  await paused(inactive.id);
  expect((await post({ loanId: accounts[0].id })).status).toBe(201);
  expect((await stored())[0].selectedPhoneNumberId).toBe(secondary.id);
});

test('explicit foreign or unverified choices fail on POST and PATCH without changing membership or audit', async () => {
  const member = await paused(secondary.id);
  for (const phoneId of [foreign.id, primary.id, inactive.id]) {
    expect((await post({ loanId: accounts[0].id, selectedPhoneNumberId: phoneId })).status).toBe(422);
    expect((await patch(member.id, { status: 'active', selectedPhoneNumberId: phoneId })).status).toBe(422);
  }
  expect((await stored())[0]).toMatchObject({ status: 'paused', selectedPhoneNumberId: secondary.id });
  expect((await audits()).length).toBe(0);
});

test('PATCH activation resolves the same verified contact and persists it with its audit', async () => {
  const member = await paused(primary.id);
  const res = await patch(member.id, { status: 'active' });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ id: member.id, status: 'active', selectedPhoneNumberId: secondary.id });
  expect((await audits())[0]).toMatchObject({ action: 'status_and_phone_changed', details: { previousPhoneNumberId: primary.id, selectedPhoneNumberId: secondary.id } });
});

test('revoked verification prevents activation through both routes without partial writes', async () => {
  const member = await paused(primary.id);
  await db.update(phoneNumbers).set({ isVerified: false }).where(eq(phoneNumbers.id, secondary.id));
  expect((await post({ loanId: accounts[0].id })).status).toBe(422);
  expect((await patch(member.id, { status: 'active' })).status).toBe(422);
  expect((await stored())[0].status).toBe('paused');
  expect((await audits()).length).toBe(0);
});

test('reference records cannot be activated with PATCH but can still be paused', async () => {
  const member = await paused(secondary.id);
  await db.update(loans).set({ isSeeded: true }).where(eq(loans.id, accounts[0].id));
  expect((await patch(member.id, { status: 'active' })).status).toBe(422);
  expect((await patch(member.id, { status: 'paused' })).status).toBe(200);
  expect((await stored())[0].status).toBe('paused');
});

test('invalid membership status is rejected without an audit row', async () => {
  const member = await paused(secondary.id);
  expect((await patch(member.id, { status: 'invented_status' })).status).toBe(400);
  expect((await audits()).length).toBe(0);
});

test('bulk enrollment rolls back earlier rows and audits when a later account fails validation', async () => {
  const sorted = [...accounts].sort((a, b) => a.id.localeCompare(b.id));
  await db.update(loans).set({ isSeeded: true }).where(eq(loans.id, sorted[1].id));
  expect((await post({ loanIds: sorted.map(a => a.id) })).status).toBe(422);
  expect((await stored()).length).toBe(0);
  expect((await audits()).length).toBe(0);
});

test('concurrent duplicate enrollments create one membership and one audit', async () => {
  const responses = await Promise.all([post({ loanId: accounts[0].id }), post({ loanId: accounts[0].id })]);
  expect(responses.map(r => r.status)).toEqual([201, 201]);
  expect((await stored()).length).toBe(1);
  expect((await audits()).length).toBe(1);
});
