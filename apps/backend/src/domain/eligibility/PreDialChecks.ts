import { BlockReasonEnum, type BlockReason } from '@delinquency/contracts';

export interface PreDialContext {
  isBrowserTest?: boolean;
  isOwnerAuthorizedTelephoneTest?: boolean;
  requestedCallbackDue?: boolean;
  channel?: 'browser' | 'telephone';
  loan: {
    id: string;
    recordPurpose?: string;
    dpd: number;
    isBankrupt: boolean;
    isLitigation: boolean;
    isDeceased: boolean;
    hasLossMitigation: boolean;
    hasActiveDispute: boolean;
    contactAttemptCount: number;
    priorityScore: number | string | null;
    isScra?: boolean;
    hasLegalTrigger?: boolean;
  };
  phone: {
    id: string;
    phoneE164: string;
    lineType: string;
    tcpaConsent: boolean | null;
    dnc: boolean;
    timezoneIana: string | null;
    isHygieneVerified: boolean | null;
    isVerified?: boolean | null;
    isActive?: boolean;
    preferredContactWindowStart: string | null;
    preferredContactWindowEnd: string | null;
  };
  campaign: {
    id: string;
    dpdMin: number;
    dpdMax: number;
    maxAttempts: number;
    dailyCap: number;
    weeklyCap: number;
    cooldownHours: number;
  };
  accountDnc: boolean;
  numberDnc: boolean;
  activeV1Restrictions: Array<{
    id: string;
    timeStart: string | null;
    timeEnd: string | null;
    restrictionStart?: Date | null;
    restrictionEnd?: Date | null;
    timezoneIana?: string | null;
    dayOfWeek?: unknown;
  }>;
  pendingCallbacks: Array<{
    id: string;
    callbackScheduledDatetime: Date;
    sourceType?: string;
    assignedContactId?: string|null;
  }>;
  recentCallAttempts: Array<{
    id: string;
    initiatedAt: Date;
    isTechnicalFailure: boolean;
  }>;
  simulatedPriorAttempt?: {
    initiatedAt: Date;
    isTechnicalFailure?: boolean;
  };
  activeConcurrentCalls: number;
  maxConcurrentAllowed?: number;
  simulatedLocalHour?: number; // for unit tests
}

export interface CheckResult {
  check: string;
  passed: boolean;
  blockReason?: BlockReason;
  reason?: string;
}

export function checkC1CampaignScope(ctx: PreDialContext): CheckResult {
  if ((ctx.isBrowserTest || ctx.loan.recordPurpose === 'browser_test') && ctx.channel !== 'browser' && !ctx.isOwnerAuthorizedTelephoneTest) return {check:'C1_CAMPAIGN_SCOPE',passed:false,blockReason:BlockReasonEnum.BLOCKED_OTHER,reason:'Browser-test accounts cannot enter telephone dispatch.'};
  const inScope = ctx.loan.dpd >= ctx.campaign.dpdMin && ctx.loan.dpd <= ctx.campaign.dpdMax;
  return {
    check: 'C1_CAMPAIGN_SCOPE',
    passed: inScope,
    blockReason: inScope ? undefined : BlockReasonEnum.BLOCKED_OUT_OF_SCOPE,
    reason: inScope ? undefined : `Loan DPD ${ctx.loan.dpd} outside campaign bounds [${ctx.campaign.dpdMin}, ${ctx.campaign.dpdMax}]`
  };
}

export function checkC2aHardExclusions(ctx: PreDialContext): CheckResult {
  if (ctx.loan.hasLegalTrigger || ctx.loan.isScra) {
    return { check: 'C2a_HARD_EXCLUSION', passed: false, blockReason: BlockReasonEnum.BLOCKED_OTHER,
      reason: ctx.loan.hasLegalTrigger ? 'Legal trigger requires human compliance handling' : 'Servicemember protection requires specialist handling' };
  }
  if (ctx.loan.isBankrupt) {
    return { check: 'C2a_HARD_EXCLUSION', passed: false, blockReason: BlockReasonEnum.BLOCKED_BANKRUPTCY, reason: 'Active bankruptcy on record' };
  }
  if (ctx.loan.isLitigation) {
    return { check: 'C2a_HARD_EXCLUSION', passed: false, blockReason: BlockReasonEnum.BLOCKED_LITIGATION, reason: 'Active litigation on record' };
  }
  if (ctx.loan.isDeceased) {
    return { check: 'C2a_HARD_EXCLUSION', passed: false, blockReason: BlockReasonEnum.BLOCKED_DECEASED, reason: 'Borrower deceased' };
  }
  return { check: 'C2a_HARD_EXCLUSION', passed: true };
}

export function checkC2bLossMitigation(ctx: PreDialContext): CheckResult {
  if (ctx.loan.hasLossMitigation) {
    return { check: 'C2b_LOSS_MITIGATION', passed: false, blockReason: BlockReasonEnum.BLOCKED_LOSS_MITIGATION, reason: 'Active loss mitigation program in progress' };
  }
  return { check: 'C2b_LOSS_MITIGATION', passed: true };
}

export function checkC2cActiveDispute(ctx: PreDialContext): CheckResult {
  if (ctx.loan.hasActiveDispute) {
    return { check: 'C2c_ACTIVE_DISPUTE', passed: false, blockReason: BlockReasonEnum.BLOCKED_ACTIVE_DISPUTE, reason: 'Active billing/balance dispute pending research' };
  }
  return { check: 'C2c_ACTIVE_DISPUTE', passed: true };
}

export function checkC3Dnc(ctx: PreDialContext): CheckResult {
  if (ctx.accountDnc) {
    return { check: 'C3_DNC', passed: false, blockReason: BlockReasonEnum.BLOCKED_DNC_ACCOUNT, reason: 'Account-wide Do Not Call active' };
  }
  if (ctx.numberDnc || ctx.phone.dnc) {
    return { check: 'C3_DNC', passed: false, blockReason: BlockReasonEnum.BLOCKED_DNC_NUMBER, reason: 'Number-specific Do Not Call active' };
  }
  return { check: 'C3_DNC', passed: true };
}

export function checkC4PhoneHygiene(ctx: PreDialContext): CheckResult {
  if (ctx.phone.isActive === false || !/^\+[1-9]\d{7,14}$/.test(ctx.phone.phoneE164)) {
    return { check: 'C4_PHONE_HYGIENE', passed: false, blockReason: BlockReasonEnum.BLOCKED_PHONE_HYGIENE, reason: 'An active, valid E.164 contact number is required' };
  }
  if (ctx.channel === 'browser') {
    if(ctx.isBrowserTest)return {check:'C4_PHONE_HYGIENE',passed:true,reason:'Browser-test audio uses this device microphone. Contact ownership and carrier verification are not prerequisites and are not granted.'};
    return { check: 'C4_PHONE_HYGIENE', passed: ctx.phone.isVerified === true,
      blockReason: ctx.phone.isVerified === true ? undefined : BlockReasonEnum.BLOCKED_PHONE_HYGIENE,
      reason: ctx.phone.isVerified === true ? 'Internally verified contact; carrier checks do not apply to browser audio' : 'A team member must verify this contact explicitly' };
  }
  if(ctx.channel==='telephone'&&ctx.isOwnerAuthorizedTelephoneTest)return {check:'C4_PHONE_HYGIENE',passed:true,reason:'Owner-authorized team telephone destination; provider recipient approval is checked at dispatch. This does not assert production carrier hygiene.'};
  if (ctx.phone.isHygieneVerified && ctx.phone.lineType !== 'unknown') {
    return { check: 'C4_PHONE_HYGIENE', passed: true };
  }
  return { check: 'C4_PHONE_HYGIENE', passed: false, blockReason: BlockReasonEnum.BLOCKED_PHONE_HYGIENE, reason: 'Phone hygiene unverified or invalid number' };
}

export function checkC5TcpaConsent(ctx: PreDialContext): CheckResult {
  if(ctx.channel==='telephone'&&ctx.isOwnerAuthorizedTelephoneTest)return {check:'C5_TCPA_CONSENT',passed:true,reason:'Explicit authorization for this scoped team telephone call; stored borrower consent remains unchanged.'};
  if (ctx.channel === 'browser') return { check: 'C5_TCPA_CONSENT', passed: true, reason: 'Browser microphone audio places no telephone call; telephone consent remains unchanged' };
  if (ctx.phone.lineType === 'mobile' && ctx.phone.tcpaConsent !== true) {
    return { check: 'C5_TCPA_CONSENT', passed: false, blockReason: BlockReasonEnum.BLOCKED_NO_CONSENT, reason: 'Mobile autodial requires documented express TCPA consent' };
  }
  return { check: 'C5_TCPA_CONSENT', passed: true };
}

export function checkC6Timezone(ctx: PreDialContext): CheckResult {
  if (!ctx.phone.timezoneIana) {
    return { check: 'C6_TIMEZONE', passed: false, blockReason: BlockReasonEnum.BLOCKED_TIMEZONE_MISSING, reason: 'Borrower local timezone is missing' };
  }
  try {
    Intl.DateTimeFormat(undefined, { timeZone: ctx.phone.timezoneIana });
  } catch {
    return { check: 'C6_TIMEZONE', passed: false, blockReason: BlockReasonEnum.BLOCKED_TIMEZONE_UNVERIFIED, reason: `Invalid timezone identifier: ${ctx.phone.timezoneIana}` };
  }
  return { check: 'C6_TIMEZONE', passed: true };
}

export const CONFIGURED_CALLING_HOURS = {
  startHour: 8,
  endHour: 21,
  startDisplay: '8:00 AM',
  endDisplay: '9:00 PM',
  display: '8:00 AM – 9:00 PM',
  permissibleWindowBorrowerLocal: '8:00 AM – 9:00 PM Borrower Local',
  timezoneBasis: 'Borrower Local Time',
  policySource: 'CODE_POLICY_PRE_DIAL_CHECKS',
  statuteReference: '15 U.S.C. §1692c(a)(1) & CFPB Regulation F',
  governingRegulation: 'CFPB Reg F § 1006.6(b)(1) & TCPA calling hours',
  backendEnforcementSource: 'apps/backend/src/domain/eligibility/PreDialChecks.ts:checkC7CallingWindow',
  description: "The current calling-time guardrail is configured as 8:00 AM–9:00 PM in the borrower's local time. The backend resolves the borrower's timezone and checks this window before contact. Known inconvenient times, preferred contact hours and other applicable restrictions may impose stricter limits. This setting is an operational policy, not a standalone legal authorization."
};

export function checkC7CallingWindow(ctx: PreDialContext, now: Date = new Date()): CheckResult {
  if(ctx.channel==='browser'&&ctx.isBrowserTest)return {check:'C7_CALLING_WINDOW',passed:true,reason:'Voluntary browser-only practice does not dial a borrower. Outbound calling hours do not apply; telephone dispatch remains prohibited.'};
  let localHour = ctx.simulatedLocalHour;
  if (localHour === undefined && ctx.phone.timezoneIana) {
    try {
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: ctx.phone.timezoneIana,
        hour: 'numeric',
        hour12: false
      });
      localHour = parseInt(formatter.format(now), 10);
    } catch {
      return { check: 'C7_CALLING_WINDOW', passed: false, blockReason: BlockReasonEnum.BLOCKED_TIMEZONE_UNVERIFIED, reason: 'Cannot evaluate calling window without a valid borrower timezone' };
    }
  }

  if (localHour === undefined) return { check: 'C7_CALLING_WINDOW', passed: false, blockReason: BlockReasonEnum.BLOCKED_TIMEZONE_MISSING, reason: 'Borrower timezone is required' };
  const hour = localHour % 24;
  // Legal window 8am to 9pm (8 <= hour < 21)
  if (hour < CONFIGURED_CALLING_HOURS.startHour || hour >= CONFIGURED_CALLING_HOURS.endHour) {
    return {
      check: 'C7_CALLING_WINDOW',
      passed: false,
      blockReason: BlockReasonEnum.BLOCKED_LEGAL_CALLING_WINDOW,
      reason: `Current local time ${hour}:00 is outside configured contact hours 08:00-21:00`
    };
  }
  return { check: 'C7_CALLING_WINDOW', passed: true };
}

export function checkC8Pcw(ctx: PreDialContext, now: Date = new Date()): CheckResult {
  if(ctx.requestedCallbackDue)return {check:'C8_PREFERRED_CONTACT_WINDOW',passed:true,reason:'Explicit borrower-requested callback takes precedence over ordinary preferred hours.'};
  if (!ctx.phone.preferredContactWindowStart || !ctx.phone.preferredContactWindowEnd) {
    return { check: 'C8_PREFERRED_CONTACT_WINDOW', passed: true };
  }
  if (!ctx.phone.timezoneIana) return {check:'C8_PREFERRED_CONTACT_WINDOW',passed:false,blockReason:BlockReasonEnum.BLOCKED_TIMEZONE_MISSING,reason:'Borrower timezone is required to evaluate preferred hours'};
  // If PCW is provided, evaluate constraint
  let localTimeStr = '14:00:00';
  if (ctx.phone.timezoneIana) {
    try {
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: ctx.phone.timezoneIana,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      });
      localTimeStr = formatter.format(now).replace(/^24:/, '00:');
    } catch { return { check: 'C8_PREFERRED_CONTACT_WINDOW', passed: false, blockReason: BlockReasonEnum.BLOCKED_TIMEZONE_UNVERIFIED, reason: 'Cannot evaluate preferred hours without a valid borrower timezone' }; }
  }

  const start = ctx.phone.preferredContactWindowStart;
  const end = ctx.phone.preferredContactWindowEnd;
  const normalizedStart = start.length === 5 ? `${start}:00` : start;
  const normalizedEnd = end.length === 5 ? `${end}:00` : end;
  const inWindow = normalizedStart <= normalizedEnd ? localTimeStr >= normalizedStart && localTimeStr < normalizedEnd : localTimeStr >= normalizedStart || localTimeStr < normalizedEnd;
  if (!inWindow) {
    return {
      check: 'C8_PREFERRED_CONTACT_WINDOW',
      passed: false,
      blockReason: BlockReasonEnum.BLOCKED_PREFERRED_CONTACT_WINDOW,
      reason: `Local time ${localTimeStr} is outside preferred window ${start} - ${end}`
    };
  }
  return { check: 'C8_PREFERRED_CONTACT_WINDOW', passed: true };
}

export function checkC9V1Restrictions(ctx: PreDialContext, now: Date = new Date()): CheckResult {
  const active = ctx.activeV1Restrictions.filter(r => {
    if (r.restrictionStart && new Date(r.restrictionStart) > now) return false;
    if (r.restrictionEnd && new Date(r.restrictionEnd) <= now) return false;
    if (!r.timeStart && !r.timeEnd && (!Array.isArray(r.dayOfWeek) || !r.dayOfWeek.length)) return true;
    try {
      const zone = r.timezoneIana || ctx.phone.timezoneIana;
      if (!zone) return true;
      let weekday = new Intl.DateTimeFormat('en-US',{timeZone:zone,weekday:'short'}).format(now).toLowerCase();
      const days = ['sun','mon','tue','wed','thu','fri','sat'];
      const time = new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(now);
      // Overnight restrictions belong to the weekday on which the prohibited interval began.
      if(r.timeStart&&r.timeEnd&&r.timeStart>r.timeEnd&&time<r.timeEnd)weekday=days[(days.indexOf(weekday)+6)%7];
      if (Array.isArray(r.dayOfWeek) && r.dayOfWeek.length) {
        const known = r.dayOfWeek.map(d => typeof d === 'number' ? days[d] : String(d).slice(0,3).toLowerCase());
        if (known.some(d => !days.includes(d))) return true; // Unknown restriction encoding fails closed.
        if (!known.includes(weekday)) return false;
      }
      if (!r.timeStart || !r.timeEnd) return true;
      const start = r.timeStart.length === 5 ? `${r.timeStart}:00` : r.timeStart;
      const end = r.timeEnd.length === 5 ? `${r.timeEnd}:00` : r.timeEnd;
      return start <= end ? time >= start && time < end : time >= start || time < end;
    } catch { return true; }
  });
  if (active.length > 0) {
    return {
      check: 'C9_V1_RESTRICTION',
      passed: false,
      blockReason: BlockReasonEnum.BLOCKED_V1_RESTRICTION,
      reason: 'Active borrower temporary no-call restriction is currently in effect'
    };
  }
  return { check: 'C9_V1_RESTRICTION', passed: true };
}

export interface CooldownEvaluationResult {
  passed: boolean;
  blockReason?: BlockReason;
  reason?: string;
  elapsedHours: number;
  cooldownHours: number;
}

export function evaluateCooldown(
  elapsedHours: number,
  cooldownHours: number
): CooldownEvaluationResult {
  if (!Number.isFinite(elapsedHours) || !Number.isFinite(cooldownHours)) {
    return {
      passed: false,
      blockReason: BlockReasonEnum.BLOCKED_COOLDOWN,
      reason: 'Invalid cooldown parameter: elapsedHours and cooldownHours must be finite numbers',
      elapsedHours: Number.isFinite(elapsedHours) ? elapsedHours : 0,
      cooldownHours: Number.isFinite(cooldownHours) ? cooldownHours : 4
    };
  }

  if (elapsedHours < 0) {
    return {
      passed: false,
      blockReason: BlockReasonEnum.BLOCKED_COOLDOWN,
      reason: 'Invalid cooldown: elapsed hours cannot be negative (attempt in future)',
      elapsedHours,
      cooldownHours
    };
  }

  const safeCooldown = Math.max(0, cooldownHours);
  if (elapsedHours < safeCooldown) {
    return {
      passed: false,
      blockReason: BlockReasonEnum.BLOCKED_COOLDOWN,
      reason: `Cooldown active: ${elapsedHours.toFixed(1)}h elapsed < ${safeCooldown}h required`,
      elapsedHours,
      cooldownHours: safeCooldown
    };
  }

  return {
    passed: true,
    elapsedHours,
    cooldownHours: safeCooldown
  };
}

export function checkC10CooldownAndCaps(ctx: PreDialContext, now: Date = new Date()): CheckResult {
  const validAttempts = ctx.recentCallAttempts.filter(a => !a.isTechnicalFailure && new Date(a.initiatedAt) <= now);
  const daily = validAttempts.filter(a => now.getTime() - new Date(a.initiatedAt).getTime() < 86400000).length;
  const weekly = validAttempts.filter(a => now.getTime() - new Date(a.initiatedAt).getTime() < 7 * 86400000).length;
  if (daily >= ctx.campaign.dailyCap) return { check: 'C10_COOLDOWN_CAPS', passed: false, blockReason: BlockReasonEnum.BLOCKED_DAILY_CAP, reason: `${daily} attempts in the last 24 hours; limit ${ctx.campaign.dailyCap}` };
  if (weekly >= ctx.campaign.weeklyCap) return { check: 'C10_COOLDOWN_CAPS', passed: false, blockReason: BlockReasonEnum.BLOCKED_WEEKLY_CAP, reason: `${weekly} attempts in the last 7 days; limit ${ctx.campaign.weeklyCap}` };
  if (ctx.loan.contactAttemptCount >= ctx.campaign.maxAttempts) {
    return {
      check: 'C10_COOLDOWN_CAPS',
      passed: false,
      blockReason: BlockReasonEnum.BLOCKED_MAX_ATTEMPTS,
      reason: `Maximum campaign attempts reached (${ctx.loan.contactAttemptCount}/${ctx.campaign.maxAttempts})`
    };
  }

  // Check cooldown from last non-tech attempt (persisted actual attempt or QA simulated prior attempt)
  const lastAttempt = ctx.recentCallAttempts.find(a => !a.isTechnicalFailure) ||
    (ctx.simulatedPriorAttempt && !ctx.simulatedPriorAttempt.isTechnicalFailure ? ctx.simulatedPriorAttempt : null);
  if (lastAttempt&&!ctx.requestedCallbackDue) {
    const elapsedHours = (now.getTime() - new Date(lastAttempt.initiatedAt).getTime()) / (1000 * 60 * 60);
    const evalRes = evaluateCooldown(elapsedHours, ctx.campaign.cooldownHours);
    if (!evalRes.passed) {
      return {
        check: 'C10_COOLDOWN_CAPS',
        passed: false,
        blockReason: evalRes.blockReason,
        reason: evalRes.reason
      };
    }
  }

  return { check: 'C10_COOLDOWN_CAPS', passed: true };
}

export function checkC11PendingCallback(ctx: PreDialContext, now: Date = new Date()): CheckResult {
  if(ctx.channel==='browser')return {check:'C11_CALLBACK',passed:true,reason:'A voluntary browser conversation does not dispatch or cancel a scheduled phone callback.'};
  const pendingFuture = ctx.pendingCallbacks.find(c => c.sourceType!=='SPECIALIST_CALLBACK'&&c.sourceType!=='QA_SCENARIO'&&!c.assignedContactId&&new Date(c.callbackScheduledDatetime) > now);
  if (pendingFuture) {
    return {
      check: 'C11_CALLBACK',
      passed: false,
      blockReason: BlockReasonEnum.BLOCKED_CALLBACK_PENDING,
      reason: `Callback scheduled for future time: ${new Date(pendingFuture.callbackScheduledDatetime).toISOString()}`
    };
  }
  return { check: 'C11_CALLBACK', passed: true };
}

export function checkC12Capacity(ctx: PreDialContext): CheckResult {
  const max = ctx.maxConcurrentAllowed ?? 5;
  if (ctx.activeConcurrentCalls >= max) {
    return {
      check: 'C12_CAPACITY',
      passed: false,
      blockReason: BlockReasonEnum.BLOCKED_CAPACITY,
      reason: `Active calling load at capacity: ${ctx.activeConcurrentCalls}/${max}`
    };
  }
  return { check: 'C12_CAPACITY', passed: true };
}
