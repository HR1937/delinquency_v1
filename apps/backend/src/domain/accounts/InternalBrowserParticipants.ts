import { db } from '../../db/client';
import { config } from '../../config';

export async function internalBrowserParticipants() {
  if (!config.BROWSER_TEST_PARTICIPATION_CONFIRMED_AT || !Number.isFinite(Date.parse(config.BROWSER_TEST_PARTICIPATION_CONFIRMED_AT))) return [];
  try { new Intl.DateTimeFormat('en', { timeZone:config.BROWSER_TEST_TIMEZONE }).format(); } catch { return []; }
  const ids = new Set(config.BROWSER_TEST_PARTICIPANT_IDS.split(',').map(id => id.trim()).filter(Boolean));
  if (!ids.size) return [];
  const recipients = await db.query.qaEscalationRecipients.findMany();
  return recipients.filter(r => ids.has(r.id) && r.isActive && /^\+[1-9]\d{7,14}$/.test(r.phoneE164)).map(r => ({
    id:r.id, label:`${/^Escalation Contact/i.test(r.displayName)?'Team participant':r.displayName} · ${r.phoneE164.slice(-4)}`, phoneMasked:`•••• ${r.phoneE164.slice(-4)}`,
    timezone:config.BROWSER_TEST_TIMEZONE, participationConfirmedAt:config.BROWSER_TEST_PARTICIPATION_CONFIRMED_AT,
    purpose:'internal_team_test', confirmationSource:'project_owner',
  }));
}
