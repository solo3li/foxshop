import { create } from 'zustand';
import { api } from '../services/api';
import { storage } from '../services/storage';

const WALLET_CACHE_KEY = 'foxshop_driver_wallet_cache_v1';

export interface WalletTransactionItem {
  id: string;
  type: 'EARNING' | 'PAYOUT' | 'COD_DEPOSIT';
  title: string;
  subtitle: string;
  amount: number;
  date: string;
  rawDate: string;
  status: 'COMPLETED' | 'PENDING' | 'REJECTED';
  statusDisplay?: string;
  referenceNumber?: string;
  receiptScreenshotUrl?: string | null;
  balanceBefore?: string;
  balanceAfter?: string;
  rejectionReason?: string;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
}

interface WalletState {
  transactions: WalletTransactionItem[];
  balance: string;
  currency: string;
  isLoading: boolean;
  hydrateFromCache: () => Promise<void>;
  fetchTransactions: () => Promise<void>;
  getTransactionById: (id: string) => WalletTransactionItem | undefined;
}

let walletCacheHydrated = false;

export const useWalletStore = create<WalletState>((set, get) => ({
  transactions: [],
  balance: '0.00',
  currency: 'EGP',
  isLoading: false,

  hydrateFromCache: async () => {
    if (walletCacheHydrated) return;
    walletCacheHydrated = true;
    try {
      const raw = await storage.getItem(WALLET_CACHE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const current = get();
        if (current.transactions.length === 0) {
          set({
            transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
            balance: typeof parsed.balance === 'string' ? parsed.balance : current.balance,
            currency: typeof parsed.currency === 'string' ? parsed.currency : current.currency,
          });
        }
      }
    } catch {
      // Ignore corrupt cache
    }
  },

  fetchTransactions: async () => {
    if (!walletCacheHydrated) {
      await get().hydrateFromCache();
    }

    const hasCachedData = get().transactions.length > 0;
    if (!hasCachedData) {
      set({ isLoading: true });
    }

    const res = await api.get<{
      balance?: string;
      currency?: string;
      transactions?: Array<{
        id: string;
        amount: string | number;
        transaction_type: string;
        type_display?: string;
        reference_id?: string;
        description?: string;
        created_at: string;
        payout_status?: string;
        payout_status_display?: string;
        balance_before?: string;
        balance_after?: string;
        rejection_reason?: string;
        reviewed_by_name?: string | null;
        reviewed_at?: string | null;
        receipt_screenshot_url?: string | null;
        approved_by_name?: string | null;
        approved_at?: string | null;
      }>;
      settlements?: Array<{
        id: string;
        amount: string | number;
        status: string;
        status_display?: string;
        reference_number?: string;
        receipt_screenshot_url?: string | null;
        balance_before?: string;
        balance_after?: string;
        rejection_reason?: string;
        approved_by_name?: string | null;
        approved_at?: string | null;
        notes?: string;
        created_at: string;
      }>;
    }>('/api/v1/driver/wallet/transactions/');

    if (res.data) {
      const mappedTxs: WalletTransactionItem[] = (res.data.transactions || []).map((tx) => {
        const amt = parseFloat(String(tx.amount)) || 0;
        const type: WalletTransactionItem['type'] =
          tx.transaction_type === 'PAYOUT' && amt < 0
            ? 'PAYOUT'
            : tx.transaction_type === 'REFUND' || amt > 0
            ? 'EARNING'
            : 'PAYOUT';
        const txStatus: WalletTransactionItem['status'] =
          tx.payout_status === 'PENDING'
            ? 'PENDING'
            : tx.payout_status === 'REJECTED'
            ? 'REJECTED'
            : 'COMPLETED';
        return {
          id: String(tx.id),
          type,
          title: tx.type_display || (amt < 0 ? 'سحب أرباح' : 'إيداع أرباح'),
          subtitle: tx.description || tx.reference_id || '',
          amount: amt,
          date: tx.created_at ? new Date(tx.created_at).toLocaleString('ar-EG') : '',
          rawDate: tx.created_at || '',
          status: txStatus,
          statusDisplay:
            tx.payout_status_display ||
            (txStatus === 'PENDING'
              ? 'بانتظار المراجعة والتحويل'
              : txStatus === 'REJECTED'
              ? 'مرفوض (تم رد المبلغ)'
              : 'مكتملة'),
          referenceNumber: tx.reference_id || String(tx.id).slice(0, 8).toUpperCase(),
          receiptScreenshotUrl: tx.receipt_screenshot_url || null,
          balanceBefore: tx.balance_before,
          balanceAfter: tx.balance_after,
          rejectionReason: tx.rejection_reason,
          reviewedByName: tx.reviewed_by_name || tx.approved_by_name || null,
          reviewedAt: (tx.reviewed_at || tx.approved_at)
            ? new Date(String(tx.reviewed_at || tx.approved_at)).toLocaleString('ar-EG')
            : null,
        };
      });

      const mappedSettlements: WalletTransactionItem[] = (res.data.settlements || []).map((s) => ({
        id: `settle-${s.id}`,
        type: 'COD_DEPOSIT',
        title: 'توريد عهدة نقدية (COD)',
        subtitle: s.notes || `سند #${String(s.id).slice(0, 8)}`,
        amount: -(parseFloat(String(s.amount)) || 0),
        date: s.created_at ? new Date(s.created_at).toLocaleString('ar-EG') : '',
        rawDate: s.created_at || '',
        status:
          s.status === 'APPROVED'
            ? 'COMPLETED'
            : s.status === 'REJECTED'
            ? 'REJECTED'
            : 'PENDING',
        statusDisplay:
          s.status_display ||
          (s.status === 'APPROVED'
            ? 'معتمد ومورد'
            : s.status === 'REJECTED'
            ? 'مرفوض'
            : 'بانتظار المراجعة'),
        referenceNumber: s.reference_number || String(s.id).slice(0, 8).toUpperCase(),
        receiptScreenshotUrl: s.receipt_screenshot_url || null,
        balanceBefore: s.balance_before,
        balanceAfter: s.balance_after,
        rejectionReason: s.rejection_reason,
        reviewedByName: s.approved_by_name,
        reviewedAt: s.approved_at ? new Date(s.approved_at).toLocaleString('ar-EG') : null,
      }));

      const merged = [...mappedSettlements, ...mappedTxs].sort((a, b) =>
        (b.rawDate || '').localeCompare(a.rawDate || '')
      );

      const nextBalance = res.data.balance || '0.00';
      const nextCurrency = res.data.currency || 'EGP';

      set({
        transactions: merged,
        balance: nextBalance,
        currency: nextCurrency,
        isLoading: false,
      });

      void storage.setItem(
        WALLET_CACHE_KEY,
        JSON.stringify({
          balance: nextBalance,
          currency: nextCurrency,
          transactions: merged.slice(0, 100),
        })
      );
    } else {
      set({ isLoading: false });
    }
  },

  getTransactionById: (id: string) => {
    return get().transactions.find((t) => String(t.id) === String(id));
  },
}));

// Pre-warm SWR cache in background for instant wallet render
void useWalletStore.getState().hydrateFromCache();
