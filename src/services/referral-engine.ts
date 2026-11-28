import crypto from 'crypto';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { db, withTransaction } from '../db/index.ts';
import {
  auditLogs,
  bookings,
  ledgerEntries,
  referralEvents,
  referralRewards,
  users,
} from '../db/schema.ts';

export const MIN_QUALIFYING_BOOKING_PAISE = 50000; // Rs. 500 minimum completed booking
export const CUSTOMER_REFERRAL_REWARD_PAISE = 25000; // Rs. 250
export const STAFF_REFERRAL_REWARD_PAISE = 50000; // Rs. 500

export type ReferralType =
  | 'customer_to_customer'
  | 'staff_to_staff'
  | 'staff_to_customer'
  | 'vendor_to_customer'
  | 'doctor_attribution';

function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

function normalizePhone(raw?: string | null): string {
  if (!raw) return '';
  return raw.replace(/[^0-9]/g, '').slice(-10);
}

export async function generateUniqueReferralCode(prefix = 'KRN'): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const token = crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
    const candidate = `${prefix}-${token}`;
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.referralCode, candidate))
      .limit(1);
    if (!existing) return candidate;
  }
  return `${prefix}-${Date.now().toString(36).toUpperCase()}`;
}

export async function ensureUserReferralCode(userId: string): Promise<string> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new Error('User account not found.');
  if (user.referralCode && user.referralCode.trim()) return user.referralCode;

  const newCode = await generateUniqueReferralCode();
  await db
    .update(users)
    .set({ referralCode: newCode, updatedAt: new Date() })
    .where(eq(users.id, user.id));
  return newCode;
}

export async function regenerateUserReferralCode(userId: string): Promise<string> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new Error('User account not found.');

  const [activeEvent] = await db
    .select({ id: referralEvents.id })
    .from(referralEvents)
    .where(
      and(
        eq(referralEvents.referrerUserId, user.id),
        ne(referralEvents.status, 'rejected')
      )
    )
    .limit(1);

  if (activeEvent) {
    throw new Error('Referral code cannot be rotated after referrals have already been tracked or rewarded.');
  }

  const nextCode = await generateUniqueReferralCode();
  await db
    .update(users)
    .set({ referralCode: nextCode, updatedAt: new Date() })
    .where(eq(users.id, user.id));

  await db.insert(auditLogs).values({
    actorUserId: user.id,
    actorKarncareId: user.karncareId,
    action: 'REFERRAL_CODE_GENERATED',
    entityType: 'user',
    entityId: user.karncareId,
    details: { previousCode: user.referralCode || null, newCode: nextCode },
  });

  return nextCode;
}

export function deriveReferralType(referrerRole: string, refereeRole: string): ReferralType {
  if (referrerRole === 'doctor') return 'doctor_attribution';
  if (referrerRole === 'staff' && refereeRole === 'staff') return 'staff_to_staff';
  if (referrerRole === 'staff') return 'staff_to_customer';
  if (['pharmacy', 'vendor', 'agency', 'hospital', 'clinic', 'ambulance'].includes(referrerRole)) {
    return 'vendor_to_customer';
  }
  return 'customer_to_customer';
}

export function calculateRewardPaise(referralType: string): number {
  if (referralType === 'doctor_attribution') return 0; // Anti-kickback compliance
  if (referralType === 'staff_to_staff') return STAFF_REFERRAL_REWARD_PAISE;
  return CUSTOMER_REFERRAL_REWARD_PAISE;
}

export async function validateReferralCodeForUser(params: {
  userId: string;
  referralCode: string;
}): Promise<{
  valid: boolean;
  reason: string;
  referralCode: string;
  referrerName?: string;
  referrerKarncareId?: string;
  referralType?: ReferralType;
  projectedRewardPaise: number;
}> {
  const normalized = normalizeCode(params.referralCode);
  if (!normalized) {
    return {
      valid: false,
      reason: 'Referral code cannot be empty.',
      referralCode: normalized,
      projectedRewardPaise: 0,
    };
  }

  const [currentUser] = await db.select().from(users).where(eq(users.id, params.userId)).limit(1);
  if (!currentUser) {
    return {
      valid: false,
      reason: 'Authenticated user profile not found.',
      referralCode: normalized,
      projectedRewardPaise: 0,
    };
  }

  const [referrer] = await db
    .select()
    .from(users)
    .where(eq(users.referralCode, normalized))
    .limit(1);

  if (!referrer) {
    return {
      valid: false,
      reason: 'Invalid referral code. No matching Karncare member found.',
      referralCode: normalized,
      projectedRewardPaise: 0,
    };
  }

  if (!referrer.isActive || referrer.verificationStatus === 'suspended') {
    return {
      valid: false,
      reason: 'Referrer account is suspended or inactive.',
      referralCode: normalized,
      projectedRewardPaise: 0,
    };
  }

  const sameMobile =
    normalizePhone(currentUser.mobile) !== '' &&
    normalizePhone(currentUser.mobile) === normalizePhone(referrer.mobile);
  if (
    referrer.id === currentUser.id ||
    referrer.email.toLowerCase() === currentUser.email.toLowerCase() ||
    sameMobile
  ) {
    return {
      valid: false,
      reason: 'Self-referrals are blocked by Karncare anti-fraud policy.',
      referralCode: normalized,
      projectedRewardPaise: 0,
    };
  }

  if (currentUser.referredByCode) {
    return {
      valid: false,
      reason: `Account is already attributed to referral code ${currentUser.referredByCode}.`,
      referralCode: normalized,
      projectedRewardPaise: 0,
    };
  }

  const referralType = deriveReferralType(referrer.role, currentUser.role);
  const projectedRewardPaise = calculateRewardPaise(referralType);

  return {
    valid: true,
    reason:
      referralType === 'doctor_attribution'
        ? 'Valid doctor attribution code (zero financial reward per clinical anti-kickback policy).'
        : 'Referral code verified and eligible upon completion of first qualifying booking.',
    referralCode: referrer.referralCode,
    referrerName: referrer.fullName,
    referrerKarncareId: referrer.karncareId,
    referralType,
    projectedRewardPaise,
  };
}

export async function registerUserWithReferralCode(params: {
  userId: string;
  referralCode: string;
}) {
  const validation = await validateReferralCodeForUser(params);
  if (!validation.valid) {
    throw new Error(validation.reason);
  }

  const [currentUser] = await db.select().from(users).where(eq(users.id, params.userId)).limit(1);
  const [referrer] = await db
    .select()
    .from(users)
    .where(eq(users.referralCode, validation.referralCode))
    .limit(1);

  if (!currentUser || !referrer) {
    throw new Error('Unable to resolve referrer or user profile.');
  }

  const userPhone = normalizePhone(currentUser.mobile);
  if (userPhone) {
    const duplicatePhoneEvents = await db
      .select()
      .from(referralEvents)
      .where(
        and(
          eq(referralEvents.referrerUserId, referrer.id),
          eq(referralEvents.refereeMobile, userPhone),
          ne(referralEvents.status, 'rejected')
        )
      )
      .limit(1);

    if (duplicatePhoneEvents[0]) {
      await db.insert(referralEvents).values({
        referrerUserId: referrer.id,
        referralCode: referrer.referralCode,
        refereeUserId: currentUser.id,
        refereeName: currentUser.fullName,
        refereeMobile: userPhone,
        refereeRole: currentUser.role,
        referralType: validation.referralType || 'customer_to_customer',
        status: 'rejected',
        rejectionReason: 'Anti-fraud rule: Duplicate mobile number already referred',
        rewardPaise: 0,
      });
      throw new Error('Anti-fraud check: This mobile number has already been referred by this member.');
    }
  }

  const referralType = validation.referralType || 'customer_to_customer';
  const rewardPaise = calculateRewardPaise(referralType);

  return withTransaction(async (tx) => {
    const [updatedUser] = await tx
      .update(users)
      .set({
        referredByCode: referrer.referralCode,
        updatedAt: new Date(),
      })
      .where(eq(users.id, currentUser.id))
      .returning();

    // Check if referrer previously logged an invite matching refereeName or mobile
    const existingPendingInvites = await tx
      .select()
      .from(referralEvents)
      .where(
        and(
          eq(referralEvents.referrerUserId, referrer.id),
          eq(referralEvents.status, 'registered')
        )
      )
      .orderBy(desc(referralEvents.createdAt));

    const matchedInvite = existingPendingInvites.find(
      (ev) =>
        !ev.refereeUserId &&
        ((userPhone && normalizePhone(ev.refereeMobile) === userPhone) ||
          ev.refereeName.trim().toLowerCase() === currentUser.fullName.trim().toLowerCase())
    );

    let eventRow;
    if (matchedInvite) {
      const [updatedEvent] = await tx
        .update(referralEvents)
        .set({
          referralCode: referrer.referralCode,
          refereeUserId: currentUser.id,
          refereeMobile: userPhone || matchedInvite.refereeMobile,
          refereeRole: currentUser.role,
          referralType,
          status: 'verified',
          rewardPaise,
          updatedAt: new Date(),
        })
        .where(eq(referralEvents.id, matchedInvite.id))
        .returning();
      eventRow = updatedEvent;
    } else {
      const [insertedEvent] = await tx
        .insert(referralEvents)
        .values({
          referrerUserId: referrer.id,
          referralCode: referrer.referralCode,
          refereeUserId: currentUser.id,
          refereeName: currentUser.fullName,
          refereeMobile: userPhone || null,
          refereeRole: currentUser.role,
          referralType,
          status: 'verified',
          rewardPaise,
        })
        .returning();
      eventRow = insertedEvent;
    }

    await tx.insert(auditLogs).values({
      actorUserId: currentUser.id,
      actorKarncareId: currentUser.karncareId,
      action: 'REFERRAL_REGISTRATION_TRACKED',
      entityType: 'referral_event',
      entityId: eventRow.id,
      details: {
        referralCode: referrer.referralCode,
        referrerKarncareId: referrer.karncareId,
        referralType,
        projectedRewardPaise: rewardPaise,
      },
    });

    return { user: updatedUser, referralEvent: eventRow };
  });
}

export async function createReferralInvite(params: {
  referrerUserId: string;
  refereeName: string;
  refereeRole?: string;
  refereeMobile?: string;
  referralType?: string;
}) {
  const [referrer] = await db
    .select()
    .from(users)
    .where(eq(users.id, params.referrerUserId))
    .limit(1);
  if (!referrer) throw new Error('Referrer user not found.');

  const cleanName = params.refereeName.trim();
  const cleanPhone = normalizePhone(params.refereeMobile);

  if (
    !cleanName ||
    cleanName.toLowerCase() === referrer.fullName.trim().toLowerCase() ||
    (cleanPhone && cleanPhone === normalizePhone(referrer.mobile))
  ) {
    throw new Error('Self-referrals are blocked by Karncare anti-fraud policy.');
  }

  const refCode = await ensureUserReferralCode(referrer.id);
  const referralType =
    (params.referralType as ReferralType | undefined) ||
    deriveReferralType(referrer.role, params.refereeRole || 'customer');

  // Duplicate mobile check
  if (cleanPhone) {
    const [dup] = await db
      .select()
      .from(referralEvents)
      .where(
        and(
          eq(referralEvents.referrerUserId, referrer.id),
          eq(referralEvents.refereeMobile, cleanPhone),
          ne(referralEvents.status, 'rejected')
        )
      )
      .limit(1);

    if (dup) {
      const [rejectedEv] = await db
        .insert(referralEvents)
        .values({
          referrerUserId: referrer.id,
          referralCode: refCode,
          refereeName: cleanName,
          refereeMobile: cleanPhone,
          refereeRole: params.refereeRole || 'customer',
          referralType,
          status: 'rejected',
          rejectionReason: 'Anti-fraud rule: Duplicate mobile number detected',
          rewardPaise: 0,
        })
        .returning();
      return rejectedEv;
    }
  }

  const rewardPaise = calculateRewardPaise(referralType);
  const [ev] = await db
    .insert(referralEvents)
    .values({
      referrerUserId: referrer.id,
      referralCode: refCode,
      refereeName: cleanName,
      refereeMobile: cleanPhone || null,
      refereeRole: params.refereeRole || 'customer',
      referralType,
      status: 'registered',
      rewardPaise,
    })
    .returning();

  return ev;
}

export function evaluateRewardEligibility(params: {
  bookingStatus: string;
  paymentStatus: string;
  totalPaise: number;
  referralType: string;
  referrerIsActive: boolean;
  referrerVerificationStatus: string;
  sameActorDetected: boolean;
  alreadyRewardedForEvent: boolean;
  priorUserRewardsCount: number;
}): { eligible: boolean; reason: string; rewardPaise: number } {
  if (params.alreadyRewardedForEvent) {
    return {
      eligible: false,
      reason: 'Reward already issued for this referral event.',
      rewardPaise: 0,
    };
  }
  if (params.priorUserRewardsCount > 0) {
    return {
      eligible: false,
      reason: 'Referred user has already triggered a first-booking referral reward.',
      rewardPaise: 0,
    };
  }
  if (params.sameActorDetected) {
    return {
      eligible: false,
      reason: 'Self-referrals are blocked by Karncare anti-fraud policy.',
      rewardPaise: 0,
    };
  }
  if (!params.referrerIsActive || params.referrerVerificationStatus === 'suspended') {
    return {
      eligible: false,
      reason: 'Referrer account is inactive or suspended.',
      rewardPaise: 0,
    };
  }
  if (params.bookingStatus !== 'completed') {
    return {
      eligible: false,
      reason: 'Booking must reach completed status before reward eligibility is granted.',
      rewardPaise: 0,
    };
  }
  if (params.paymentStatus !== 'paid') {
    return {
      eligible: false,
      reason: 'Booking payment must be settled before issuing a referral reward.',
      rewardPaise: 0,
    };
  }
  if (params.totalPaise < MIN_QUALIFYING_BOOKING_PAISE) {
    return {
      eligible: false,
      reason: `Booking value must be at least Rs. ${MIN_QUALIFYING_BOOKING_PAISE / 100} to qualify.`,
      rewardPaise: 0,
    };
  }
  if (params.referralType === 'doctor_attribution') {
    return {
      eligible: false,
      reason: 'Compliance guard: Doctor attributions do not receive financial kickbacks.',
      rewardPaise: 0,
    };
  }

  const rewardPaise = calculateRewardPaise(params.referralType);
  return {
    eligible: true,
    reason: `Qualifying booking completed (${params.referralType.replace(/_/g, ' ')}).`,
    rewardPaise,
  };
}

export async function processReferralOnBookingCompletion(bookingId: string): Promise<{
  processed: boolean;
  outcome: 'none' | 'credited' | 'already_rewarded' | 'rejected';
  referralEventId?: string;
  referralRewardId?: string;
  rewardCode?: string;
  rewardPaise?: number;
  reason?: string;
}> {
  const [booking] = await db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!booking) return { processed: false, outcome: 'none', reason: 'Booking not found' };

  const [referee] = await db
    .select()
    .from(users)
    .where(eq(users.id, booking.customerUserId))
    .limit(1);
  if (!referee) return { processed: false, outcome: 'none', reason: 'Customer account not found' };

  // Find an active referral_event linked to this referee user
  let [eventRow] = await db
    .select()
    .from(referralEvents)
    .where(eq(referralEvents.refereeUserId, referee.id))
    .orderBy(desc(referralEvents.createdAt))
    .limit(1);

  // Fallback: if referee has referredByCode set on users but no referral_event row yet, create one
  if (!eventRow && referee.referredByCode) {
    const [referrerFromCode] = await db
      .select()
      .from(users)
      .where(eq(users.referralCode, referee.referredByCode))
      .limit(1);

    if (referrerFromCode) {
      const refType = deriveReferralType(referrerFromCode.role, referee.role);
      const [created] = await db
        .insert(referralEvents)
        .values({
          referrerUserId: referrerFromCode.id,
          referralCode: referrerFromCode.referralCode,
          refereeUserId: referee.id,
          refereeName: referee.fullName,
          refereeMobile: normalizePhone(referee.mobile) || null,
          refereeRole: referee.role,
          referralType: refType,
          status: 'verified',
          rewardPaise: calculateRewardPaise(refType),
        })
        .returning();
      eventRow = created;
    }
  }

  if (!eventRow) {
    return { processed: false, outcome: 'none', reason: 'No referral attribution on customer account' };
  }

  if (eventRow.status === 'rejected') {
    return {
      processed: true,
      outcome: 'rejected',
      referralEventId: eventRow.id,
      rewardPaise: 0,
      reason: eventRow.rejectionReason || 'Referral event previously rejected by anti-fraud or eligibility rules.',
    };
  }

  // Idempotency check: if referral_rewards already exists for this referral_event, return cleanly
  const [existingReward] = await db
    .select()
    .from(referralRewards)
    .where(eq(referralRewards.referralEventId, eventRow.id))
    .limit(1);

  if (existingReward) {
    return {
      processed: true,
      outcome: 'already_rewarded',
      referralEventId: eventRow.id,
      referralRewardId: existingReward.id,
      rewardCode: existingReward.rewardCode,
      rewardPaise: existingReward.grossRewardPaise,
      reason: 'Referral reward already issued for this referral event.',
    };
  }

  const [referrer] = await db
    .select()
    .from(users)
    .where(eq(users.id, eventRow.referrerUserId))
    .limit(1);

  if (!referrer) {
    return { processed: false, outcome: 'none', reason: 'Referrer user record not found' };
  }

  const [priorRewardCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(referralRewards)
    .where(eq(referralRewards.refereeUserId, referee.id));

  const sameMobile =
    normalizePhone(referrer.mobile) !== '' &&
    normalizePhone(referrer.mobile) === normalizePhone(referee.mobile);
  const sameActorDetected =
    referrer.id === referee.id ||
    referrer.email.toLowerCase() === referee.email.toLowerCase() ||
    sameMobile;

  const eligibility = evaluateRewardEligibility({
    bookingStatus: booking.status,
    paymentStatus: booking.paymentStatus,
    totalPaise: booking.totalPaise,
    referralType: eventRow.referralType,
    referrerIsActive: referrer.isActive,
    referrerVerificationStatus: referrer.verificationStatus,
    sameActorDetected,
    alreadyRewardedForEvent: Boolean(existingReward),
    priorUserRewardsCount: priorRewardCountRow?.count ?? 0,
  });

  if (!eligibility.eligible) {
    await db
      .update(referralEvents)
      .set({
        qualifyingBookingId: booking.id,
        status: 'rejected',
        rejectionReason: eligibility.reason,
        rewardPaise: 0,
        updatedAt: new Date(),
      })
      .where(eq(referralEvents.id, eventRow.id));

    await db.insert(auditLogs).values({
      actorUserId: referee.id,
      actorKarncareId: referee.karncareId,
      action: 'REFERRAL_REWARD_REJECTED',
      entityType: 'referral_event',
      entityId: eventRow.id,
      details: {
        bookingCode: booking.bookingCode,
        reason: eligibility.reason,
      },
    });

    return {
      processed: true,
      outcome: 'rejected',
      referralEventId: eventRow.id,
      rewardPaise: 0,
      reason: eligibility.reason,
    };
  }

  const rewardCode = `RWD-2026-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const result = await withTransaction(async (tx) => {
    const [updatedEvent] = await tx
      .update(referralEvents)
      .set({
        qualifyingBookingId: booking.id,
        status: 'reward_approved',
        rewardPaise: eligibility.rewardPaise,
        rejectionReason: null,
        updatedAt: new Date(),
      })
      .where(eq(referralEvents.id, eventRow.id))
      .returning();

    const [rewardLedger] = await tx
      .insert(ledgerEntries)
      .values({
        ledgerType: 'referral_reward',
        bookingId: booking.id,
        accountId: referrer.karncareId,
        direction: 'credit',
        amountPaise: eligibility.rewardPaise,
        description: `Referral reward ${rewardCode} for completed booking ${booking.bookingCode}`,
        makerCheckerStatus: 'approved',
      })
      .returning();

    await tx.insert(ledgerEntries).values({
      ledgerType: 'customer_service_credit',
      bookingId: booking.id,
      accountId: referrer.karncareId,
      direction: 'credit',
      amountPaise: eligibility.rewardPaise,
      description: `Spendable service credit from referral reward ${rewardCode}`,
      makerCheckerStatus: 'approved',
    });

    const [rewardRow] = await tx
      .insert(referralRewards)
      .values({
        referralEventId: updatedEvent.id,
        referrerUserId: referrer.id,
        refereeUserId: referee.id,
        bookingId: booking.id,
        rewardCode,
        referralType: updatedEvent.referralType,
        grossRewardPaise: eligibility.rewardPaise,
        currency: 'INR',
        eligibilityReason: eligibility.reason,
        status: 'credited',
        ledgerEntryId: rewardLedger.id,
        creditedAt: new Date(),
      })
      .returning();

    await tx.insert(auditLogs).values({
      actorUserId: referee.id,
      actorKarncareId: referee.karncareId,
      action: 'REFERRAL_REWARD_CREDITED',
      entityType: 'referral_reward',
      entityId: rewardRow.id,
      details: {
        rewardCode,
        referralEventId: updatedEvent.id,
        referrerKarncareId: referrer.karncareId,
        bookingCode: booking.bookingCode,
        grossRewardPaise: eligibility.rewardPaise,
      },
    });

    return { updatedEvent, rewardRow };
  });

  return {
    processed: true,
    outcome: 'credited',
    referralEventId: result.updatedEvent.id,
    referralRewardId: result.rewardRow.id,
    rewardCode: result.rewardRow.rewardCode,
    rewardPaise: result.rewardRow.grossRewardPaise,
    reason: eligibility.reason,
  };
}
