import { createAdminClient } from '@/lib/supabase/admin';

export function normalizeRef(ref: string | null | undefined): string {
  if (!ref) return '';
  return ref.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
}

export function damerauLevenshtein(a: string, b: string): number {
  const al = a.length;
  const bl = b.length;
  if (!al) return bl;
  if (!bl) return al;

  const matrix: number[][] = Array.from({ length: al + 1 }, () => Array(bl + 1).fill(0));

  for (let i = 0; i <= al; i++) matrix[i][0] = i;
  for (let j = 0; j <= bl; j++) matrix[0][j] = j;

  for (let i = 1; i <= al; i++) {
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1, // deletion
        matrix[i][j - 1] + 1, // insertion
        matrix[i - 1][j - 1] + cost // substitution
      );

      // Transposition check
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        matrix[i][j] = Math.min(matrix[i][j], matrix[i - 2][j - 2] + 1);
      }
    }
  }

  return matrix[al][bl];
}

export interface DuplicateCheckInput {
  organizationId: string;
  paymentRef?: string | null;
  paymentMode?: string | null;
  amount?: number | null;
  vendor?: string | null;
  expenseDate?: string | null;
  requestId?: string | null;
  fileHash?: string | null;
  excludeExpenseId?: string | null;
}

export interface DuplicateCheckResult {
  isDuplicate: boolean;
  reason?: string;
  matchedRef?: string;
  matchedExpenseId?: string;
  matchedRequestNo?: string;
  matchedAmount?: number;
  matchedDate?: string;
}

export async function detectDuplicateExpense(
  input: DuplicateCheckInput
): Promise<DuplicateCheckResult> {
  const {
    organizationId,
    paymentRef,
    paymentMode,
    amount,
    vendor,
    expenseDate,
    requestId,
    fileHash,
    excludeExpenseId,
  } = input;
  const admin = createAdminClient();

  // 1. Check duplicate receipt file hash if supplied
  if (fileHash) {
    const { data: actMatches } = await admin
      .from('petty_cash_activity')
      .select('request_id, metadata, request:petty_cash_requests(request_no)')
      .eq('organization_id', organizationId)
      .eq('action', 'expense_recorded')
      .limit(100);

    if (actMatches && actMatches.length > 0) {
      const hashMatch = actMatches.find((a) => {
        const meta = (a.metadata || {}) as any;
        const hashes: string[] = Array.isArray(meta.file_hashes) ? meta.file_hashes : [];
        if (meta.file_hash) hashes.push(meta.file_hash);
        return hashes.includes(fileHash);
      });
      if (hashMatch) {
        const reqNo = (hashMatch.request as any)?.request_no || 'another request';
        return {
          isDuplicate: true,
          reason: `This exact receipt image was already claimed and saved in request ${reqNo}. Re-uploading duplicate receipts is prevented.`,
          matchedRequestNo: reqNo,
        };
      }
    }
  }

  // 2. Fetch existing active expenses for this organization
  const { data: existingExpenses, error } = await admin
    .from('petty_cash_expenses')
    .select(
      'id, request_id, expense_date, amount, vendor, payment_mode, payment_ref, request:petty_cash_requests(request_no)'
    )
    .eq('organization_id', organizationId)
    .neq('review_status', 'rejected')
    .order('created_at', { ascending: false })
    .limit(300);

  if (error || !existingExpenses || existingExpenses.length === 0) {
    return { isDuplicate: false };
  }

  const filtered = excludeExpenseId
    ? existingExpenses.filter((e) => e.id !== excludeExpenseId)
    : existingExpenses;

  const normInputRef = normalizeRef(paymentRef);
  const isNonCash = paymentMode !== 'Cash';

  // 3. Check UTR / Payment Reference Duplicate (Exact & Near Match)
  if (normInputRef && normInputRef.length >= 4 && isNonCash) {
    for (const exp of filtered) {
      const expNormRef = normalizeRef(exp.payment_ref);
      if (!expNormRef || expNormRef.length < 4) continue;

      const reqNo = (exp.request as any)?.request_no || 'another request';

      // Exact match
      if (normInputRef === expNormRef) {
        return {
          isDuplicate: true,
          reason: `Duplicate payment reference: UTR '${paymentRef}' was already claimed on ${exp.expense_date} (${reqNo}) for ₹${exp.amount}.`,
          matchedRef: exp.payment_ref,
          matchedExpenseId: exp.id,
          matchedRequestNo: reqNo,
          matchedAmount: exp.amount,
          matchedDate: exp.expense_date,
        };
      }

      // Near match (Levenshtein distance <= 1 for references of length >= 8)
      if (normInputRef.length >= 8 && expNormRef.length >= 8) {
        const distance = damerauLevenshtein(normInputRef, expNormRef);
        if (distance === 1) {
          return {
            isDuplicate: true,
            reason: `Suspicious payment reference: '${paymentRef}' is a 1-character typo of '${exp.payment_ref}' already claimed in ${reqNo}. Please verify.`,
            matchedRef: exp.payment_ref,
            matchedExpenseId: exp.id,
            matchedRequestNo: reqNo,
            matchedAmount: exp.amount,
            matchedDate: exp.expense_date,
          };
        }
      }
    }
  }

  // 4. Identical Transaction Heuristic: Same vendor + amount + date within request
  if (amount && vendor && expenseDate && requestId) {
    const identical = filtered.find(
      (e) =>
        e.request_id === requestId &&
        Number(e.amount) === Number(amount) &&
        (e.vendor || '').toLowerCase().trim() === vendor.toLowerCase().trim() &&
        e.expense_date === expenseDate
    );

    if (identical) {
      return {
        isDuplicate: true,
        reason: `An identical expense of ₹${amount} for '${vendor}' on ${expenseDate} has already been logged in this request.`,
        matchedExpenseId: identical.id,
        matchedAmount: identical.amount,
      };
    }
  }

  return { isDuplicate: false };
}
