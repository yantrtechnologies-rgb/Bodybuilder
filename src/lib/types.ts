export type Role = 'super_admin' | 'owner' | 'manager' | 'receptionist' | 'trainer' | 'member';
export type StatusKey = 'prospect' | 'trial' | 'active' | 'expiring' | 'overdue' | 'expired' | 'frozen' | 'suspended' | 'cancelled';

export interface User { id: number; name: string; email: string; role: Role; gymId: number | null; memberId: number | null; mfa: boolean; branchId: number | null }
export interface GymBrand { id: number; name: string; slug: string; logo: string | null; primaryColor: string; currency: string; tagline: string | null }
export interface Session { user: User; gym: GymBrand | null; perms: string[]; features: string[] }

export interface SaasPlan { id: number; code: string; name: string; priceMonthly: number; priceYearly: number; maxMembers: number | null; maxStaff: number | null; features: string[]; active: boolean }
export interface Meta { platformName: string; trialDays: number; saasPlans: SaasPlan[] }

export interface Plan {
  id: number; name: string; category: string; durationValue: number; durationUnit: 'day' | 'week' | 'month' | 'year';
  price: number; admissionFee: number; taxPercent: number; description: string | null; active: boolean;
}

export interface Member {
  id: number; code: string; qrToken: string; name: string; email: string | null; phone: string | null; gender: string | null; dob: string | null;
  address: string | null; emergencyContact: string | null; goal: string | null; notes?: string | null; healthNotes: string | null;
  height: number | null; goalWeight: number | null; avatar: string | null; trainerId: number | null; trainerName: string | null;
  planId: number | null; planName: string | null; startDate: string | null; endDate: string | null; hold: string | null; autoRenew: boolean; whatsappOptIn: boolean; smsOptIn: boolean; branchId: number | null; branchName: string | null; joinedAt: string;
  lastVisit: string | null; visits: number; hasAccount: boolean; balance: number; nextDue: string | null; status: StatusKey; daysLeft: number | null;
}

export interface Staff { id: number; name: string; email?: string; phone?: string | null; role: Role; active?: boolean; mfa?: boolean; branchId?: number | null; salary?: number | null; shift?: string | null }

export interface Attendance { id: number; memberId: number; memberName: string; memberCode: string; date: string; checkIn: string | null; checkOut: string | null; method: string }

export interface Invoice {
  id: number; number: string; memberId: number | null; memberName: string; memberCode: string | null; issueDate: string; dueDate: string;
  subtotal: number; discount: number; tax: number; total: number; amountPaid: number; status: 'unpaid' | 'partial' | 'paid' | 'void'; note: string | null; payLinkUrl: string | null;
}
export interface Payment {
  id: number; invoiceId: number; invoiceNumber: string; memberId: number | null; memberName: string; receiptNo: string; kind: 'payment' | 'refund';
  amount: number; method: string | null; date: string; reference: string | null; note: string | null; refundOf: number | null; createdBy: string | null;
}
export interface InvoiceDetail extends Invoice {
  items: { description: string; amount: number }[];
  payments: { id: number; receiptNo: string; kind: 'payment' | 'refund'; amount: number; method: string | null; date: string; reference: string | null; note: string | null }[];
  member: { name: string; code: string; phone: string | null; email: string | null; address: string | null } | null;
  gym: { name: string; businessName: string | null; address: string | null; city: string | null; phone: string | null; email: string | null; gstin: string | null; logo: string | null; currency: string; terms: string | null };
}

export interface Lead {
  id: number; name: string; phone: string | null; email: string | null; source: string | null; interest: string | null; stage: string;
  assignedTo: number | null; assignedName: string | null; followUp: string | null; lostReason: string | null; memberId: number | null; createdAt: string; updatedAt: string;
  activities?: { id: number; kind: string; note: string | null; byName: string | null; at: string }[];
}

export interface Notice { id: number; kind: string; title: string; body: string; readAt: string | null; createdAt: string; memberName?: string | null; channel?: string; status?: string; emailStatus?: string | null; emailError?: string | null; waStatus?: string | null; waError?: string | null; smsStatus?: string | null; smsError?: string | null }

export interface WeightEntry { id: number; memberId: number; memberName: string; date: string; weight: number }
export interface DailyLog {
  id: number; memberId: number; memberName: string; date: string; workout: string | null; duration: number | null;
  calories: number | null; water: number | null; sleep: number | null; mood: number | null; notes: string | null;
}
export interface Exercise { name: string; sets: number | null; reps: string | null }
export interface Workout { id: number; title: string; level: string | null; focus: string | null; days: string | null; notes: string | null; exercises: Exercise[]; memberId: number | null; memberName: string | null }

export interface GymSettings extends GymBrand {
  checkinToken?: string; onlinePayments: boolean; emailConfigured: boolean; whatsappConfigured: boolean; whatsappSender: string | null; smsConfigured: boolean; smsSender: string | null; renewDaysBefore: number; listed: boolean; referralPoints: number; deviceKeySet: boolean;
  businessName: string | null; ownerName: string | null; email: string | null; phone: string | null; address: string | null; city: string | null; gstin: string | null;
  about: string | null; hours: string | null; terms: string | null; memberPrefix: string; reminderOffsets: number[]; blockOverdueCheckin: boolean; maxStaffDiscount: number;
  rzpKeyId: string | null; rzpConfigured: boolean; rzpWebhookConfigured: boolean;
  subscription: { state: 'trial' | 'active' | 'grace' | 'locked'; status: string; ends: string | null; planName: string | null; maxMembers: number | null; maxStaff: number | null; features: string[]; graceDays: number; payOnline: boolean; planId: number | null; billingCycle: string; autopay: { status: 'created' | 'active' | 'pending' | 'halted' | 'paused'; planName: string; cycle: string; amount: number; firstCharge: string | null; url: string; subscriptionId: string } | null; payKeyId: string | null; payments: { planName: string; cycle: string; amount: number; periodStart: string; periodEnd: string; method: string | null; paidAt: string }[] };
  usage: { members: number; staff: number };
  referral: { code: string; rewardDays: number; referred: { name: string; createdAt: string; status: string; rewardDays: number }[] };
}

export interface Branch { id: number; name: string; address: string | null; phone: string | null; active: boolean }
