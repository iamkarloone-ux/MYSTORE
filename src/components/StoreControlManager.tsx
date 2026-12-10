import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import {
  Store,
  Files,
  Wrench,
  ShoppingBag,
  Settings,
  Save,
  Loader2,
  RefreshCw,
  Trash2,
  ExternalLink,
  Eye,
  EyeOff,
  CheckCircle2,
  Receipt,
  ShieldCheck,
  Clock,
  X,
  Plus,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useNotification } from '../context/NotificationContext';
import PaymentWorkflowSimulatorModal from './PaymentWorkflowSimulatorModal';

interface AdminCurrencyPackage {
  id: string;
  price: number;
  silver: number;
  gold: number;
  enabled: boolean;
}

const DEFAULT_ADMIN_CURRENCY_PACKAGES: AdminCurrencyPackage[] = [
  { id: 'tier_30', price: 30, silver: 1_600_000, gold: 1_750, enabled: true },
  { id: 'tier_50', price: 50, silver: 2_500_000, gold: 2_900, enabled: true },
  { id: 'tier_70', price: 70, silver: 4_000_000, gold: 4_000, enabled: true },
  { id: 'tier_100', price: 100, silver: 6_000_000, gold: 6_000, enabled: true },
  { id: 'tier_135', price: 135, silver: 8_000_000, gold: 8_000, enabled: true },
  { id: 'tier_160', price: 160, silver: 10_000_000, gold: 10_000, enabled: true },
];

interface AdminToolControl {
  id: string;
  name: string;
  category: 'garage' | 'currency' | 'unlocks' | 'account';
  description: string;
  price: number;
  store_visible: boolean;
  reseller_enabled: boolean;
}

interface AdminProfileSetControl {
  id: string;
  label: string;
  display_name: string;
  description: string;
  price: number;
  cover_image: string;
  gallery_images?: string[];
  store_visible: boolean;
  reseller_enabled: boolean;
  vehicle_count: number;
}

interface AdminStoreOrder {
  id: string;
  reference: string;
  customer_name: string;
  contact_handle: string;
  carx_email: string;
  payment_method: string;
  notes: string;
  items: { type: string; id: string; name: string; price: number; quantity: number }[];
  total: number;
  currency_symbol: string;
  status: 'pending' | 'processing' | 'completed' | 'cancelled';
  created_at: string;
  receipt_id?: string | null;
  receipt_purged_at?: string | null;
  telegram_forwarded?: boolean;
  ai_verification?: {
    status: string;
    detected_amount: number | null;
    detected_currency: string;
    reference_number: string;
    payment_provider: string;
    confidence: number;
    reason: string;
    model_used: string;
    checked_at: string;
  };
  fulfillment?: {
    status: string;
    steps: Array<{ item: string; ok: boolean; message: string }>;
    completed_at?: string;
  };
}

interface ReceiptPurgeStatus {
  stored_count: number;
  timezone: string;
  last_purge_at: string | null;
  last_purge_count: number;
  openrouter_configured: boolean;
  telegram_configured: boolean;
}

const TIMEZONE_OPTIONS = [
  'Asia/Manila',
  'Asia/Singapore',
  'Asia/Tokyo',
  'UTC',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles',
];

const OPENROUTER_MODEL_PRESETS = [
  'google/gemini-2.5-flash',
  'openai/gpt-4o-mini',
  'qwen/qwen2.5-vl-72b-instruct',
  'meta-llama/llama-3.2-11b-vision-instruct:free',
  'google/gemini-2.0-flash-001',
  'anthropic/claude-3.5-sonnet',
];

const DEFAULT_FALLBACK_MODELS = [
  'google/gemini-2.5-flash',
  'openai/gpt-4o-mini',
  'qwen/qwen2.5-vl-72b-instruct',
  'meta-llama/llama-3.2-11b-vision-instruct:free',
  'google/gemini-2.0-flash-001',
];

export default function StoreControlManager() {
  const { success: showSuccess, error: showError } = useNotification();

  const [subTab, setSubTab] = useState<'sets' | 'tools' | 'orders' | 'settings'>('sets');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [storeName, setStoreName] = useState('CarX Street KarloWorks');
  const [heroHeadline, setHeroHeadline] = useState('');
  const [heroSubheadline, setHeroSubheadline] = useState('');
  const [currencySymbol, setCurrencySymbol] = useState('₱');
  const [contactLabel, setContactLabel] = useState('Message Support');
  const [contactUrl, setContactUrl] = useState('');
  const [storeEnabled, setStoreEnabled] = useState(true);

  const [gcashNumber, setGcashNumber] = useState('+63 912 396 3204');
  const [gcashName, setGcashName] = useState('Karl Abalunan (KA•L A.)');
  const [gcashQrUrl, setGcashQrUrl] = useState('');
  const [paymentInstructions, setPaymentInstructions] = useState('');
  const [aiVerificationEnabled, setAiVerificationEnabled] = useState(true);
  const [autoFulfillEnabled, setAutoFulfillEnabled] = useState(true);
  const [openrouterModel, setOpenrouterModel] = useState('google/gemini-2.5-flash');
  const [openrouterFallbackModels, setOpenrouterFallbackModels] = useState<string[]>([
    ...DEFAULT_FALLBACK_MODELS,
  ]);
  const [newFallbackModelInput, setNewFallbackModelInput] = useState('');
  const [receiptPurgeTimezone, setReceiptPurgeTimezone] = useState('Asia/Manila');
  const [currencyPackSilver, setCurrencyPackSilver] = useState(1_600_000);
  const [currencyPackGold, setCurrencyPackGold] = useState(1_750);
  const [silverPricePerMillion, setSilverPricePerMillion] = useState(0.2);
  const [goldPricePerThousand, setGoldPricePerThousand] = useState(0.1);
  const [currencyMinPrice, setCurrencyMinPrice] = useState(30);
  const [currencyMaxSilver, setCurrencyMaxSilver] = useState(500000000);
  const [currencyMaxGold, setCurrencyMaxGold] = useState(500000);
  const [currencyPackages, setCurrencyPackages] = useState<AdminCurrencyPackage[]>(
    DEFAULT_ADMIN_CURRENCY_PACKAGES.map((p) => ({ ...p }))
  );

  const [receiptStatus, setReceiptStatus] = useState<ReceiptPurgeStatus | null>(null);
  const [purgingReceipts, setPurgingReceipts] = useState(false);
  const [viewingReceiptUrl, setViewingReceiptUrl] = useState<string | null>(null);
  const [viewingReceiptRef, setViewingReceiptRef] = useState<string>('');
  const [loadingReceiptId, setLoadingReceiptId] = useState<string | null>(null);

  const [profileSets, setProfileSets] = useState<AdminProfileSetControl[]>([]);
  const [tools, setTools] = useState<AdminToolControl[]>([]);
  const [coverPresets, setCoverPresets] = useState<string[]>([]);
  const [orders, setOrders] = useState<AdminStoreOrder[]>([]);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [uploadingCoverLabel, setUploadingCoverLabel] = useState<string | null>(null);
  const [simulatorOpen, setSimulatorOpen] = useState<boolean>(false);

  const loadAll = async (manual = false) => {
    setLoading(true);
    try {
      const [cfgRes, ordRes, recRes] = await Promise.all([
        axios.get('/api/admin/store-config'),
        axios.get('/api/admin/store-orders'),
        axios.get('/api/admin/receipts/status'),
      ]);
      const cfg = cfgRes.data;
      setStoreName(cfg.store_name || 'CarX Street KarloWorks');
      setHeroHeadline(cfg.hero_headline || '');
      setHeroSubheadline(cfg.hero_subheadline || '');
      setCurrencySymbol(cfg.currency_symbol || '₱');
      setContactLabel(cfg.contact_label || 'Message Support');
      setContactUrl(cfg.contact_url || '');
      setStoreEnabled(cfg.store_enabled !== false);
      setGcashNumber(cfg.gcash_number || '+63 912 396 3204');
      setGcashName(cfg.gcash_name || 'Karl Abalunan (KA•L A.)');
      setGcashQrUrl(cfg.gcash_qr_url || '');
      setPaymentInstructions(cfg.payment_instructions || '');
      setAiVerificationEnabled(cfg.ai_verification_enabled !== false);
      setAutoFulfillEnabled(cfg.auto_fulfill_enabled !== false);
      setOpenrouterModel(cfg.openrouter_model || 'google/gemini-2.5-flash');
      setOpenrouterFallbackModels(
        Array.isArray(cfg.openrouter_fallback_models) && cfg.openrouter_fallback_models.length > 0
          ? cfg.openrouter_fallback_models
          : [...DEFAULT_FALLBACK_MODELS]
      );
      setReceiptPurgeTimezone(cfg.receipt_purge_timezone || 'Asia/Manila');
      setCurrencyPackSilver(Number(cfg.currency_pack_silver ?? 1_600_000));
      setCurrencyPackGold(Number(cfg.currency_pack_gold ?? 1_750));
      setSilverPricePerMillion(Number(cfg.silver_price_per_million ?? 0.2));
      setGoldPricePerThousand(Number(cfg.gold_price_per_thousand ?? 0.1));
      setCurrencyMinPrice(Number(cfg.currency_min_price ?? 30));
      setCurrencyMaxSilver(Number(cfg.currency_max_silver ?? 500000000));
      setCurrencyMaxGold(Number(cfg.currency_max_gold ?? 500000));
      setCurrencyPackages(
        Array.isArray(cfg.currency_packages) && cfg.currency_packages.length > 0
          ? cfg.currency_packages
          : DEFAULT_ADMIN_CURRENCY_PACKAGES.map((p) => ({ ...p }))
      );
      setProfileSets(Array.isArray(cfg.profile_sets) ? cfg.profile_sets : []);
      setTools(Array.isArray(cfg.tools) ? cfg.tools : []);
      setCoverPresets(Array.isArray(cfg.cover_presets) ? cfg.cover_presets : []);
      setOrders(Array.isArray(ordRes.data) ? ordRes.data : []);
      setReceiptStatus(recRes.data || null);
      if (manual) showSuccess('Store configuration and orders refreshed.', 'Synced');
    } catch (err: any) {
      showError(err?.response?.data?.error || 'Failed to load store settings.', 'Load Error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    return () => {
      if (viewingReceiptUrl) URL.revokeObjectURL(viewingReceiptUrl);
    };
  }, [viewingReceiptUrl]);

  const persistConfig = async (
    overrides?: Partial<{
      store_name: string;
      hero_headline: string;
      hero_subheadline: string;
      currency_symbol: string;
      contact_label: string;
      contact_url: string;
      store_enabled: boolean;
      gcash_number: string;
      gcash_name: string;
      gcash_qr_url: string;
      payment_instructions: string;
      ai_verification_enabled: boolean;
      auto_fulfill_enabled: boolean;
      openrouter_model: string;
      openrouter_fallback_models: string[];
      receipt_purge_timezone: string;
      currency_pack_silver: number;
      currency_pack_gold: number;
      silver_price_per_million: number;
      gold_price_per_thousand: number;
      currency_min_price: number;
      currency_max_silver: number;
      currency_max_gold: number;
      currency_packages: AdminCurrencyPackage[];
      profile_sets: AdminProfileSetControl[];
      tools: AdminToolControl[];
    }>,
    silent = false
  ) => {
    setSaving(true);
    try {
      await axios.put('/api/admin/store-config', {
        store_name: overrides?.store_name ?? storeName,
        hero_headline: overrides?.hero_headline ?? heroHeadline,
        hero_subheadline: overrides?.hero_subheadline ?? heroSubheadline,
        currency_symbol: overrides?.currency_symbol ?? currencySymbol,
        contact_label: overrides?.contact_label ?? contactLabel,
        contact_url: overrides?.contact_url ?? contactUrl,
        store_enabled: overrides?.store_enabled ?? storeEnabled,
        gcash_number: overrides?.gcash_number ?? gcashNumber,
        gcash_name: overrides?.gcash_name ?? gcashName,
        gcash_qr_url: overrides?.gcash_qr_url ?? gcashQrUrl,
        payment_instructions: overrides?.payment_instructions ?? paymentInstructions,
        ai_verification_enabled: overrides?.ai_verification_enabled ?? aiVerificationEnabled,
        auto_fulfill_enabled: overrides?.auto_fulfill_enabled ?? autoFulfillEnabled,
        openrouter_model: overrides?.openrouter_model ?? openrouterModel,
        openrouter_fallback_models:
          overrides?.openrouter_fallback_models ?? openrouterFallbackModels,
        receipt_purge_timezone: overrides?.receipt_purge_timezone ?? receiptPurgeTimezone,
        currency_pack_silver: overrides?.currency_pack_silver ?? currencyPackSilver,
        currency_pack_gold: overrides?.currency_pack_gold ?? currencyPackGold,
        silver_price_per_million: overrides?.silver_price_per_million ?? silverPricePerMillion,
        gold_price_per_thousand: overrides?.gold_price_per_thousand ?? goldPricePerThousand,
        currency_min_price: overrides?.currency_min_price ?? currencyMinPrice,
        currency_max_silver: overrides?.currency_max_silver ?? currencyMaxSilver,
        currency_max_gold: overrides?.currency_max_gold ?? currencyMaxGold,
        currency_packages: overrides?.currency_packages ?? currencyPackages,
        profile_sets: overrides?.profile_sets ?? profileSets,
        tools: overrides?.tools ?? tools,
      });
      if (!silent) {
        showSuccess('Storefront settings and automation controls saved.', 'Store Updated');
      }
    } catch (err: any) {
      showError(err?.response?.data?.error || 'Failed to save changes.', 'Save Error');
    } finally {
      setSaving(false);
    }
  };

  const handlePurgeReceiptsNow = async () => {
    setPurgingReceipts(true);
    try {
      const res = await axios.post('/api/admin/receipts/purge');
      showSuccess(
        `Deleted ${res.data?.deletedCount ?? 0} payment receipt(s) from database & storage.`,
        'Receipts Purged'
      );
      await loadAll();
    } catch (err: any) {
      showError(err?.response?.data?.error || 'Failed to purge receipts.', 'Purge Error');
    } finally {
      setPurgingReceipts(false);
    }
  };

  const handleViewReceipt = async (order: AdminStoreOrder) => {
    setLoadingReceiptId(order.id);
    try {
      const res = await axios.get(`/api/admin/store-orders/${order.id}/receipt`, {
        responseType: 'blob',
      });
      if (viewingReceiptUrl) URL.revokeObjectURL(viewingReceiptUrl);
      const blobUrl = URL.createObjectURL(res.data);
      setViewingReceiptUrl(blobUrl);
      setViewingReceiptRef(order.reference);
    } catch (err: any) {
      showError(err?.response?.data?.error || 'Receipt is no longer stored (already purged).', 'Receipt Unavailable');
    } finally {
      setLoadingReceiptId(null);
    }
  };

  const toggleProfileSetFlag = (
    label: string,
    field: 'store_visible' | 'reseller_enabled'
  ) => {
    const next = profileSets.map((ps) =>
      ps.label === label ? { ...ps, [field]: !ps[field] } : ps
    );
    setProfileSets(next);
    persistConfig({ profile_sets: next }, true);
  };

  const updateProfileSetField = (
    label: string,
    field: keyof AdminProfileSetControl,
    value: any
  ) => {
    setProfileSets((prev) =>
      prev.map((ps) => (ps.label === label ? { ...ps, [field]: value } : ps))
    );
  };

  const handleProfileSetCoverUpload = async (label: string, file: File) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      showError('Please upload a PNG, JPG, or WEBP image.', 'Unsupported File');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showError('Cover image must be 5 MB or smaller.', 'File Too Large');
      return;
    }

    setUploadingCoverLabel(label);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') resolve(reader.result);
          else reject(new Error('Failed to read image file.'));
        };
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });

      const res = await axios.post('/api/admin/upload-image', {
        fileName: file.name,
        fileData: base64Data,
        mimeType: file.type,
        folder: 'covers',
      });

      const uploadedUrl = res.data?.url;
      if (!uploadedUrl) {
        throw new Error('No image URL returned from server.');
      }

      const next = profileSets.map((ps) =>
        ps.label === label ? { ...ps, cover_image: uploadedUrl } : ps
      );
      setProfileSets(next);
      await persistConfig({ profile_sets: next }, true);
      showSuccess('Account cover image uploaded and saved to Client Store.', 'Image Updated');
    } catch (err: any) {
      showError(
        err?.response?.data?.error || err?.message || 'Failed to upload cover image.',
        'Upload Failed'
      );
    } finally {
      setUploadingCoverLabel(null);
    }
  };

  const handleProfileSetGalleryUpload = async (label: string, fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    for (const f of files) {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) {
        showError('All inventory images must be PNG, JPG, or WEBP.', 'Unsupported File');
        return;
      }
      if (f.size > 5 * 1024 * 1024) {
        showError(`"${f.name}" is larger than 5 MB.`, 'File Too Large');
        return;
      }
    }

    setUploadingCoverLabel(label);
    try {
      const uploadedUrls: string[] = [];
      for (const file of files) {
        const base64Data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') resolve(reader.result);
            else reject(new Error('Failed to read image file.'));
          };
          reader.onerror = () => reject(new Error('Failed to read image file.'));
          reader.readAsDataURL(file);
        });

        const res = await axios.post('/api/admin/upload-image', {
          fileName: file.name,
          fileData: base64Data,
          mimeType: file.type,
          folder: 'covers',
        });
        if (res.data?.url) {
          uploadedUrls.push(res.data.url);
        }
      }

      if (uploadedUrls.length === 0) {
        throw new Error('No image URLs returned from server.');
      }

      const next = profileSets.map((ps) => {
        if (ps.label !== label) return ps;
        const currentGallery = Array.isArray(ps.gallery_images) ? ps.gallery_images : [];
        const mergedGallery = Array.from(new Set([...currentGallery, ...uploadedUrls])).slice(0, 30);
        const shouldSetCover =
          !ps.cover_image || coverPresets.includes(ps.cover_image);
        return {
          ...ps,
          cover_image: shouldSetCover ? uploadedUrls[0] : ps.cover_image,
          gallery_images: mergedGallery,
        };
      });
      setProfileSets(next);
      await persistConfig({ profile_sets: next }, true);
      showSuccess(
        `Uploaded ${uploadedUrls.length} inventory screenshot(s) for this account.`,
        'Inventory Images Saved'
      );
    } catch (err: any) {
      showError(
        err?.response?.data?.error || err?.message || 'Failed to upload inventory images.',
        'Upload Failed'
      );
    } finally {
      setUploadingCoverLabel(null);
    }
  };

  const handleRemoveGalleryImage = async (label: string, imgUrl: string) => {
    const next = profileSets.map((ps) => {
      if (ps.label !== label) return ps;
      const updatedGallery = (ps.gallery_images || []).filter((u) => u !== imgUrl);
      const nextCover =
        ps.cover_image === imgUrl
          ? updatedGallery[0] || coverPresets[0] || '/assets/store/pack_jdm_legends.jpg'
          : ps.cover_image;
      return {
        ...ps,
        cover_image: nextCover,
        gallery_images: updatedGallery,
      };
    });
    setProfileSets(next);
    await persistConfig({ profile_sets: next }, true);
    showSuccess('Removed screenshot from account gallery.', 'Image Removed');
  };

  const toggleToolFlag = (
    id: string,
    field: 'store_visible' | 'reseller_enabled'
  ) => {
    const next = tools.map((t) =>
      t.id === id ? { ...t, [field]: !t[field] } : t
    );
    setTools(next);
    persistConfig({ tools: next }, true);
  };

  const updateToolField = (id: string, field: keyof AdminToolControl, value: any) => {
    setTools((prev) => prev.map((t) => (t.id === id ? { ...t, [field]: value } : t)));
  };

  const handleBulkTools = (field: 'store_visible' | 'reseller_enabled', value: boolean) => {
    const next = tools.map((t) => ({ ...t, [field]: value }));
    setTools(next);
    persistConfig({ tools: next });
  };

  const handleOrderStatus = async (orderId: string, status: AdminStoreOrder['status']) => {
    setUpdatingOrderId(orderId);
    try {
      const res = await axios.patch(`/api/admin/store-orders/${orderId}`, { status });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.data : o)));
      showSuccess(`Order status updated to ${status}.`, 'Order Updated');
    } catch (err: any) {
      showError(err?.response?.data?.error || 'Failed to update order status.', 'Update Error');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    setUpdatingOrderId(orderId);
    try {
      await axios.delete(`/api/admin/store-orders/${orderId}`);
      setOrders((prev) => prev.filter((o) => o.id !== orderId));
      showSuccess('Order deleted.', 'Removed');
    } catch (err: any) {
      showError(err?.response?.data?.error || 'Failed to delete order.', 'Delete Error');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const visibleSetsCount = profileSets.filter((p) => p.store_visible).length;
  const visibleToolsCount = tools.filter((t) => t.store_visible).length;
  const resellerToolsCount = tools.filter((t) => t.reseller_enabled).length;
  const pendingOrdersCount = orders.filter((o) => o.status === 'pending').length;

  if (loading) {
    return (
      <div className="bg-[#0a0a0a] border border-[#1a1a1a] rounded-2xl p-16 flex flex-col items-center justify-center gap-3 text-white/40">
        <Loader2 className="w-7 h-7 animate-spin text-[#d4af37]" />
        <p className="text-xs font-mono">Loading Client Store controls...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Action & Summary Bar */}
      <div className="bg-[#0a0a0a] border border-[#1a1a1a] rounded-2xl p-6 space-y-5">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-[#0f0f12] border border-[#1c1c22] min-w-0">
            <p className="text-[10px] uppercase tracking-wider text-white/45 font-semibold truncate">
              Store Status
            </p>
            <p
              className={`text-lg font-semibold mt-1.5 whitespace-nowrap ${
                storeEnabled ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {storeEnabled ? 'Live & Open' : 'Paused'}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#0f0f12] border border-[#1c1c22] min-w-0">
            <p className="text-[10px] uppercase tracking-wider text-white/45 font-semibold truncate">
              Visible Base Accounts
            </p>
            <p className="text-lg font-mono font-semibold text-white mt-1.5 tabular-nums whitespace-nowrap">
              {visibleSetsCount} / {profileSets.length}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#0f0f12] border border-[#1c1c22] min-w-0">
            <p className="text-[10px] uppercase tracking-wider text-white/45 font-semibold truncate">
              Store / Reseller Tools
            </p>
            <p className="text-lg font-mono font-semibold text-white mt-1.5 tabular-nums whitespace-nowrap">
              {visibleToolsCount} / {resellerToolsCount}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#0f0f12] border border-[#1c1c22] min-w-0">
            <p className="text-[10px] uppercase tracking-wider text-white/45 font-semibold truncate">
              Pending Orders
            </p>
            <p className="text-lg font-mono font-semibold text-[#d4af37] mt-1.5 tabular-nums whitespace-nowrap">
              {pendingOrdersCount}
            </p>
          </div>
        </div>

        <div className="pt-4 border-t border-[#18181b] flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setSimulatorOpen(true)}
            className="px-3.5 py-2.5 bg-[#111] hover:bg-[#1a1a1a] border border-[#d4af37]/50 rounded-lg text-xs font-semibold text-[#d4af37] inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>Simulate Payment</span>
          </button>
          <button
            type="button"
            onClick={() => loadAll(true)}
            className="px-3.5 py-2.5 bg-[#111] hover:bg-[#1a1a1a] border border-[#222] rounded-lg text-xs text-white/70 hover:text-white inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Refresh</span>
          </button>
          <Link
            to="/"
            className="px-4 py-2.5 bg-[#111] hover:bg-[#1a1a1a] border border-[#2a2a2a] rounded-lg text-xs font-semibold text-white inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <Store className="w-4 h-4 text-[#d4af37]" />
            <span>View Client Store</span>
            <ExternalLink className="w-3.5 h-3.5 text-white/50" />
          </Link>
          <button
            type="button"
            disabled={saving}
            onClick={() => persistConfig()}
            className="px-5 py-2.5 bg-[#d4af37] hover:bg-[#c4a030] disabled:opacity-50 text-black rounded-lg text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{saving ? 'Saving...' : 'Save Changes'}</span>
          </button>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 bg-[#0a0a0a] border border-[#1a1a1a] p-1.5 rounded-xl">
        {[
          { id: 'sets', label: `Base Accounts (${profileSets.length})`, icon: Files },
          { id: 'tools', label: `Tools & Services (${tools.length})`, icon: Wrench },
          { id: 'orders', label: `Client Orders (${orders.length})`, icon: ShoppingBag },
          { id: 'settings', label: 'Storefront Settings', icon: Settings },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id as any)}
            className={`px-4 py-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
              subTab === tab.id
                ? 'bg-[#d4af37] text-black'
                : 'text-white/50 hover:text-white hover:bg-[#141414]'
            }`}
          >
            <tab.icon className="w-4 h-4" />
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* SUB-TAB 1: BASE ACCOUNTS VISIBILITY & PRICING */}
      {subTab === 'sets' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-white/50 px-1">
            <p>
              Control which Base Accounts appear in the public Client Store, edit their display name, price, and cover photo, and toggle Reseller access.
            </p>
          </div>

          {profileSets.length === 0 ? (
            <div className="bg-[#0a0a0a] border border-[#1a1a1a] rounded-2xl p-12 text-center text-sm text-white/40">
              No base accounts found. Add your source accounts in the Base Accounts tab first.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {profileSets.map((ps) => (
                <div
                  key={ps.label}
                  className="bg-[#0a0a0a] border border-[#1a1a1a] rounded-xl p-5 flex flex-col gap-5"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#181818] pb-4">
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="w-20 h-14 rounded-lg overflow-hidden bg-[#111] border border-[#222] shrink-0">
                        <img
                          src={ps.cover_image}
                          alt={ps.display_name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">{ps.display_name}</p>
                        <p className="text-xs font-mono text-white/40 mt-0.5 tabular-nums">
                          Base Account: {ps.label} · {ps.vehicle_count} Vehicles
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleProfileSetFlag(ps.label, 'store_visible')}
                        className={`px-3.5 py-2 rounded-lg text-xs font-semibold border inline-flex items-center gap-2 transition-colors cursor-pointer ${
                          ps.store_visible
                            ? 'bg-emerald-950/40 text-emerald-400 border-emerald-800/60 hover:bg-emerald-950/60'
                            : 'bg-[#111] text-white/40 border-[#222] hover:text-white'
                        }`}
                      >
                        {ps.store_visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span>Client Store: {ps.store_visible ? 'Shown' : 'Hidden'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleProfileSetFlag(ps.label, 'reseller_enabled')}
                        className={`px-3.5 py-2 rounded-lg text-xs font-semibold border inline-flex items-center gap-2 transition-colors cursor-pointer ${
                          ps.reseller_enabled
                            ? 'bg-[#d4af37]/15 text-[#d4af37] border-[#d4af37]/40 hover:bg-[#d4af37]/25'
                            : 'bg-red-950/30 text-red-400 border-red-800/50 hover:bg-red-950/50'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Resellers: {ps.reseller_enabled ? 'Allowed' : 'Blocked'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    <div className="md:col-span-4">
                      <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                        Store Display Name
                      </label>
                      <input
                        type="text"
                        value={ps.display_name}
                        onChange={(e) => updateProfileSetField(ps.label, 'display_name', e.target.value)}
                        className="w-full px-3 py-2 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/60"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                        Price ({currencySymbol})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={ps.price}
                        onChange={(e) => updateProfileSetField(ps.label, 'price', Number(e.target.value) || 0)}
                        className="w-full px-3 py-2 bg-[#050505] border border-[#222] rounded-lg text-xs font-mono text-white outline-none focus:border-[#d4af37]/60 tabular-nums"
                      />
                    </div>
                    <div className="md:col-span-6">
                      <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                        Store Description
                      </label>
                      <input
                        type="text"
                        value={ps.description}
                        onChange={(e) => updateProfileSetField(ps.label, 'description', e.target.value)}
                        className="w-full px-3 py-2 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/60"
                      />
                    </div>
                    <div className="md:col-span-12 space-y-3">
                      <div>
                        <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                          Main Card Cover Image (Upload Photo, Paste URL, or Pick Preset)
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <label
                            className={`px-3.5 py-2 bg-[#d4af37]/15 hover:bg-[#d4af37]/25 border border-[#d4af37]/40 text-[#d4af37] font-semibold text-xs rounded-lg inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0 ${
                              uploadingCoverLabel === ps.label ? 'opacity-60 pointer-events-none' : ''
                            }`}
                          >
                            {uploadingCoverLabel === ps.label ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {uploadingCoverLabel === ps.label ? 'Uploading...' : 'Upload Cover'}
                            </span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) handleProfileSetCoverUpload(ps.label, file);
                                e.target.value = '';
                              }}
                            />
                          </label>

                          <input
                            type="text"
                            value={ps.cover_image}
                            onChange={(e) => updateProfileSetField(ps.label, 'cover_image', e.target.value)}
                            placeholder="Paste image URL (https://...) or upload a file..."
                            className="flex-1 min-w-0 px-3 py-2 bg-[#050505] border border-[#222] rounded-lg text-xs font-mono text-white outline-none focus:border-[#d4af37]/60"
                          />

                          <select
                            value={coverPresets.includes(ps.cover_image) ? ps.cover_image : ''}
                            onChange={(e) => {
                              if (e.target.value) {
                                updateProfileSetField(ps.label, 'cover_image', e.target.value);
                              }
                            }}
                            className="sm:w-52 px-3 py-2 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/60 shrink-0"
                          >
                            <option value="">Studio Presets...</option>
                            {coverPresets.map((img, i) => (
                              <option key={img} value={img}>
                                Studio Cover {i + 1} ({img.split('/').pop()?.replace('.jpg', '')})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-[#181818]">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-white/60 font-semibold">
                              Account Inventory Screenshots Gallery ({(ps.gallery_images || []).length} Photo{(ps.gallery_images || []).length === 1 ? '' : 's'})
                            </p>
                            <p className="text-[11px] text-white/40">
                              Upload multiple screenshots showing this account&apos;s garage, cars, stats, and inventory for customers to browse.
                            </p>
                          </div>

                          <label
                            className={`px-3.5 py-2 bg-[#d4af37] hover:bg-[#c4a030] text-black font-bold text-xs rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0 ${
                              uploadingCoverLabel === ps.label ? 'opacity-60 pointer-events-none' : ''
                            }`}
                          >
                            {uploadingCoverLabel === ps.label ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Plus className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {uploadingCoverLabel === ps.label ? 'Uploading...' : 'Upload Inventory Photos (Multi-Select)'}
                            </span>
                            <input
                              type="file"
                              multiple
                              accept="image/png,image/jpeg,image/webp"
                              className="hidden"
                              onChange={(e) => {
                                handleProfileSetGalleryUpload(ps.label, e.target.files);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        </div>

                        {(ps.gallery_images || []).length > 0 ? (
                          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5 mt-2">
                            {(ps.gallery_images || []).map((imgUrl, idx) => {
                              const isCover = ps.cover_image === imgUrl;
                              return (
                                <div
                                  key={`${imgUrl}-${idx}`}
                                  className={`group relative aspect-[16/10] rounded-lg overflow-hidden bg-[#050505] border ${
                                    isCover ? 'border-[#d4af37]' : 'border-[#222]'
                                  }`}
                                >
                                  <img
                                    src={imgUrl}
                                    alt={`${ps.display_name} inventory ${idx + 1}`}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                  <div className="absolute inset-x-0 bottom-0 bg-black/80 px-1.5 py-1 flex items-center justify-between gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const next = profileSets.map((item) =>
                                          item.label === ps.label ? { ...item, cover_image: imgUrl } : item
                                        );
                                        setProfileSets(next);
                                        persistConfig({ profile_sets: next }, true);
                                      }}
                                      className={`text-[9px] font-semibold px-1.5 py-0.5 rounded cursor-pointer ${
                                        isCover
                                          ? 'bg-[#d4af37] text-black'
                                          : 'bg-white/10 text-white/80 hover:bg-white/20'
                                      }`}
                                    >
                                      {isCover ? 'Cover' : 'Set Cover'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveGalleryImage(ps.label, imgUrl)}
                                      className="p-0.5 rounded bg-red-950/80 text-red-300 hover:text-white cursor-pointer"
                                      title="Remove screenshot"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="p-3 rounded-lg bg-[#050505] border border-dashed border-[#222] text-xs text-white/35 text-center">
                            No inventory screenshots uploaded yet. Click &ldquo;Upload Inventory Photos&rdquo; to select multiple screenshots at once.
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: TOOLS VISIBILITY & RESELLER ACCESS */}
      {subTab === 'tools' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
            <p className="text-xs text-white/50">
              Control which tools appear as purchasable services in the Client Store and which tools Resellers are permitted to use.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleBulkTools('store_visible', true)}
                className="px-3 py-1.5 text-[11px] font-semibold bg-[#141414] hover:bg-[#1e1e1e] border border-[#262626] text-white/80 rounded-lg cursor-pointer"
              >
                Show All in Store
              </button>
              <button
                type="button"
                onClick={() => handleBulkTools('store_visible', false)}
                className="px-3 py-1.5 text-[11px] font-semibold bg-[#141414] hover:bg-[#1e1e1e] border border-[#262626] text-white/80 rounded-lg cursor-pointer"
              >
                Hide All in Store
              </button>
              <button
                type="button"
                onClick={() => handleBulkTools('reseller_enabled', true)}
                className="px-3 py-1.5 text-[11px] font-semibold bg-[#141414] hover:bg-[#1e1e1e] border border-[#262626] text-[#d4af37] rounded-lg cursor-pointer"
              >
                Enable All for Resellers
              </button>
            </div>
          </div>

          <div className="bg-[#0a0a0a] border border-[#1a1a1a] rounded-2xl overflow-hidden">
            <div className="divide-y divide-[#161616]">
              {tools.map((tool) => (
                <div key={tool.id} className="p-5 flex flex-col gap-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-white">{tool.name}</p>
                      <p className="text-[11px] font-mono text-white/35 mt-0.5">
                        ID: {tool.id} · Category: {tool.category}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleToolFlag(tool.id, 'store_visible')}
                        className={`px-3.5 py-2 rounded-lg text-xs font-semibold border inline-flex items-center gap-2 transition-colors cursor-pointer ${
                          tool.store_visible
                            ? 'bg-emerald-950/40 text-emerald-400 border-emerald-800/60 hover:bg-emerald-950/60'
                            : 'bg-[#111] text-white/40 border-[#222] hover:text-white'
                        }`}
                      >
                        {tool.store_visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span>Client Store: {tool.store_visible ? 'Shown' : 'Hidden'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleToolFlag(tool.id, 'reseller_enabled')}
                        className={`px-3.5 py-2 rounded-lg text-xs font-semibold border inline-flex items-center gap-2 transition-colors cursor-pointer ${
                          tool.reseller_enabled
                            ? 'bg-[#d4af37]/15 text-[#d4af37] border-[#d4af37]/40 hover:bg-[#d4af37]/25'
                            : 'bg-red-950/30 text-red-400 border-red-800/50 hover:bg-red-950/50'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Resellers: {tool.reseller_enabled ? 'Allowed' : 'Disabled'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    <div className="md:col-span-4">
                      <label className="block text-[10px] uppercase tracking-wider text-white/35 mb-1 font-semibold">
                        Store Service Title
                      </label>
                      <input
                        type="text"
                        value={tool.name}
                        onChange={(e) => updateToolField(tool.id, 'name', e.target.value)}
                        className="w-full px-3 py-2 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/60"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-[10px] uppercase tracking-wider text-white/35 mb-1 font-semibold">
                        Price ({currencySymbol})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={tool.price}
                        onChange={(e) => updateToolField(tool.id, 'price', Number(e.target.value) || 0)}
                        className="w-full px-3 py-2 bg-[#050505] border border-[#222] rounded-lg text-xs font-mono text-white outline-none focus:border-[#d4af37]/60 tabular-nums"
                      />
                    </div>
                    <div className="md:col-span-6">
                      <label className="block text-[10px] uppercase tracking-wider text-white/35 mb-1 font-semibold">
                        Client Description
                      </label>
                      <input
                        type="text"
                        value={tool.description}
                        onChange={(e) => updateToolField(tool.id, 'description', e.target.value)}
                        className="w-full px-3 py-2 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/60"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: CLIENT ORDERS */}
      {subTab === 'orders' && (
        <div className="space-y-4">
          {/* Daily 12:00 AM Receipt Cleanup Bar */}
          <div className="bg-[#0a0a0a] border border-[#1a1a1a] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Clock className="w-4 h-4 text-[#d4af37] mt-0.5 shrink-0" />
              <div className="text-xs space-y-0.5">
                <p className="text-white font-semibold">
                  Daily 12:00 AM Receipt Auto-Delete ({receiptStatus?.timezone || receiptPurgeTimezone})
                </p>
                <p className="text-white/50">
                  {receiptStatus?.stored_count ?? 0} receipt image(s) currently stored ·{' '}
                  {receiptStatus?.last_purge_at
                    ? `Last purge deleted ${receiptStatus.last_purge_count} on ${new Date(receiptStatus.last_purge_at).toLocaleString()}`
                    : 'Scheduled to purge automatically at 12:00 AM every night'}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={purgingReceipts || (receiptStatus?.stored_count ?? 0) === 0}
              onClick={handlePurgeReceiptsNow}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-red-950/30 hover:bg-red-950/50 disabled:opacity-40 text-red-300 border border-red-900/50 inline-flex items-center gap-2 transition-colors shrink-0 cursor-pointer"
            >
              {purgingReceipts ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              <span>Purge Receipts Now</span>
            </button>
          </div>

          <div className="bg-[#0a0a0a] border border-[#1a1a1a] rounded-2xl overflow-hidden">
            {orders.length === 0 ? (
              <div className="p-14 text-center text-sm text-white/40">
                No client store orders yet. Orders placed from the public storefront will appear here.
              </div>
            ) : (
              <div className="divide-y divide-[#161616]">
                {orders.map((order) => (
                  <div key={order.id} className="p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-6">
                    <div className="space-y-2.5 flex-1">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="font-mono text-sm font-bold text-[#d4af37]">{order.reference}</span>
                        <span className="text-sm font-semibold text-white">{order.customer_name}</span>
                        <span className="text-xs text-white/50 font-mono">{order.contact_handle}</span>
                        <span className="text-xs text-white/35">
                          {new Date(order.created_at).toLocaleString()}
                        </span>
                      </div>

                      <div className="text-xs text-white/60 flex flex-wrap gap-x-4 gap-y-1">
                        <span>Payment: <strong className="text-white/90">{order.payment_method}</strong></span>
                        {order.carx_email && (
                          <span>CarX Account: <strong className="text-white/90 font-mono">{order.carx_email}</strong></span>
                        )}
                        {order.telegram_forwarded && (
                          <span className="text-emerald-400">Forwarded to Telegram</span>
                        )}
                      </div>

                      {order.ai_verification && (
                        <div className="p-3 rounded-lg bg-[#0e0e11] border border-[#1f1f24] text-xs space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <ShieldCheck className="w-3.5 h-3.5 text-[#d4af37]" />
                            <span className="font-semibold text-white/90">
                              OpenRouter AI: {order.ai_verification.status.toUpperCase()}
                            </span>
                            {order.ai_verification.detected_amount !== null && (
                              <span className="font-mono text-white/70">
                                Detected: {order.ai_verification.detected_currency || order.currency_symbol}
                                {order.ai_verification.detected_amount} ({order.ai_verification.confidence}%)
                              </span>
                            )}
                            {order.ai_verification.reference_number && (
                              <span className="font-mono text-white/50">
                                Ref: {order.ai_verification.reference_number}
                              </span>
                            )}
                          </div>
                          <p className="text-white/55">{order.ai_verification.reason}</p>
                        </div>
                      )}

                      {order.fulfillment && order.fulfillment.steps.length > 0 && (
                        <div className="text-xs space-y-1 pt-1">
                          <p className="text-white/45 font-semibold">
                            Auto-Delivery ({order.fulfillment.status}):
                          </p>
                          {order.fulfillment.steps.map((st, idx) => (
                            <p key={idx} className={st.ok ? 'text-emerald-400/90' : 'text-amber-400/90'}>
                              {st.ok ? '✓' : '⚠'} {st.item}: {st.message}
                            </p>
                          ))}
                        </div>
                      )}

                      <div className="pt-1 space-y-1">
                        {order.items.map((item, idx) => (
                          <div key={idx} className="text-xs text-white/75 flex items-center gap-2 font-mono">
                            <span>• {item.name} × {item.quantity}</span>
                            <span className="text-white/40">
                              ({order.currency_symbol}{(item.price * item.quantity).toLocaleString()})
                            </span>
                          </div>
                        ))}
                      </div>

                      {order.notes && (
                        <p className="text-xs text-white/50 italic">Note: {order.notes}</p>
                      )}
                    </div>

                    <div className="flex flex-row lg:flex-col items-center lg:items-end justify-between gap-3 shrink-0">
                      <p className="font-mono text-lg font-bold text-white tabular-nums">
                        {order.currency_symbol}{order.total.toLocaleString()}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {order.receipt_id ? (
                          <button
                            type="button"
                            disabled={loadingReceiptId === order.id}
                            onClick={() => handleViewReceipt(order)}
                            className="px-3 py-1.5 bg-[#141418] hover:bg-[#1e1e24] border border-[#2a2a32] rounded-lg text-xs text-[#d4af37] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {loadingReceiptId === order.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Receipt className="w-3.5 h-3.5" />
                            )}
                            <span>Receipt</span>
                          </button>
                        ) : order.receipt_purged_at ? (
                          <span className="text-[11px] text-white/35 font-mono">Receipt purged</span>
                        ) : null}
                        <select
                          value={order.status}
                          disabled={updatingOrderId === order.id}
                          onChange={(e) => handleOrderStatus(order.id, e.target.value as any)}
                          className="px-3 py-1.5 bg-[#050505] border border-[#2a2a2a] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/60"
                        >
                          <option value="pending">Pending</option>
                          <option value="processing">Processing</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                        <button
                          type="button"
                          disabled={updatingOrderId === order.id}
                          onClick={() => handleDeleteOrder(order.id)}
                          className="w-9 h-9 flex items-center justify-center rounded-lg text-red-400/60 hover:text-red-400 hover:bg-red-950/30 transition-colors cursor-pointer"
                          title="Delete Order"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: STOREFRONT SETTINGS */}
      {subTab === 'settings' && (
        <div className="bg-[#0a0a0a] border border-[#1a1a1a] rounded-2xl p-6 space-y-6">
          <div className="flex items-center justify-between pb-5 border-b border-[#181818]">
            <div>
              <h3 className="text-base font-semibold text-white">Storefront Availability</h3>
              <p className="text-xs text-white/45 mt-1">
                Pause or re-open public browsing and client order submissions at any time.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !storeEnabled;
                setStoreEnabled(next);
                persistConfig({ store_enabled: next });
              }}
              className={`px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                storeEnabled
                  ? 'bg-emerald-950/40 text-emerald-400 border-emerald-800/60'
                  : 'bg-amber-950/40 text-amber-400 border-amber-800/60'
              }`}
            >
              {storeEnabled ? 'Store Open' : 'Store Paused'}
            </button>
          </div>

          {/* Payment Verification, OpenRouter AI & 12:00 AM Purge Automation */}
          <div className="p-5 rounded-xl bg-[#0e0e11] border border-[#1f1f24] space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#1c1c21] pb-4">
              <div>
                <h4 className="text-sm font-semibold text-white">
                  OpenRouter AI Receipt Check &amp; Auto-Delivery
                </h4>
                <p className="text-xs text-white/45 mt-0.5">
                  Checks uploaded payment receipts against the exact order total via OpenRouter, forwards receipts to Telegram, auto-syncs CarX accounts when validated, and deletes receipts daily at 12:00 AM.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const next = !aiVerificationEnabled;
                    setAiVerificationEnabled(next);
                    persistConfig({ ai_verification_enabled: next }, true);
                  }}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                    aiVerificationEnabled
                      ? 'bg-emerald-950/40 text-emerald-400 border-emerald-800/60'
                      : 'bg-[#111] text-white/45 border-[#222]'
                  }`}
                >
                  OpenRouter AI: {aiVerificationEnabled ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !autoFulfillEnabled;
                    setAutoFulfillEnabled(next);
                    persistConfig({ auto_fulfill_enabled: next }, true);
                  }}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                    autoFulfillEnabled
                      ? 'bg-[#d4af37]/15 text-[#d4af37] border-[#d4af37]/40'
                      : 'bg-[#111] text-white/45 border-[#222]'
                  }`}
                >
                  Auto-Deliver Account: {autoFulfillEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                  GCash Receiver Number (Must Match on Receipt)
                </label>
                <input
                  type="text"
                  value={gcashNumber}
                  onChange={(e) => setGcashNumber(e.target.value)}
                  placeholder="+63 912 396 3204"
                  className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-sm font-mono text-[#d4af37] outline-none focus:border-[#d4af37]/60"
                />
                <p className="text-[11px] text-white/40 mt-1">
                  AI verifies the 10-digit mobile number on uploaded GCash Express Send receipts.
                </p>
              </div>

              <div>
                <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                  GCash Receiver Display Name (Shown in Checkout · Not Enforced by AI)
                </label>
                <input
                  type="text"
                  value={gcashName}
                  onChange={(e) => setGcashName(e.target.value)}
                  placeholder="Karl Abalunan (KA•L A.)"
                  className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-sm text-white outline-none focus:border-[#d4af37]/60"
                />
                <p className="text-[11px] text-white/40 mt-1">
                  Any name on the receipt (<span className="font-mono text-white/75">KA•L A.</span>, <span className="font-mono text-white/75">Karl</span>, <span className="font-mono text-white/75">Kar</span>, etc.) is accepted — only the GCash number must match.
                </p>
              </div>

              <div className="md:col-span-2">
                <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                  GCash QR Code Image (Optional — Displayed in Checkout Step 2)
                </label>
                {gcashQrUrl ? (
                  <div className="p-3.5 rounded-lg bg-[#050505] border border-[#222] flex flex-col sm:flex-row items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <img
                        src={gcashQrUrl}
                        alt="GCash QR Preview"
                        className="w-20 h-20 object-contain rounded bg-white p-1 border border-[#333]"
                      />
                      <div className="text-xs space-y-1">
                        <p className="text-white font-semibold">GCash QR Code Active</p>
                        <p className="text-white/45">
                          Clients can scan this QR code directly in Checkout Step 2.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setGcashQrUrl('')}
                      className="px-3 py-1.5 rounded-lg bg-red-950/30 hover:bg-red-950/50 border border-red-900/50 text-xs text-red-300 cursor-pointer shrink-0"
                    >
                      Remove QR Code
                    </button>
                  </div>
                ) : (
                  <label className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-[#050505] border border-dashed border-[#2a2a32] hover:border-[#d4af37]/60 cursor-pointer transition-colors">
                    <div className="flex items-center gap-2.5 text-xs text-white/75">
                      <Upload className="w-4 h-4 text-[#d4af37] shrink-0" />
                      <span>Upload GCash QR Code image (PNG, JPG, WEBP)</span>
                    </div>
                    <span className="text-[11px] font-semibold text-[#d4af37]">Choose Image</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.size > 1_800_000) {
                          showError('QR image must be under 1.8 MB.', 'File Too Large');
                          return;
                        }
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === 'string') {
                            setGcashQrUrl(reader.result);
                          }
                        };
                        reader.readAsDataURL(file);
                      }}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              <div className="md:col-span-2">
                <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                  Payment Instructions (Shown to Clients in Step 2 &amp; Checked by AI)
                </label>
                <textarea
                  rows={3}
                  value={paymentInstructions}
                  onChange={(e) => setPaymentInstructions(e.target.value)}
                  placeholder="Send the exact order total via GCash Express Send to +63 912 396 3204 — Karl Abalunan (KA•L A.)..."
                  className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-sm text-white outline-none focus:border-[#d4af37]/60"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                  Primary OpenRouter Vision Model ID
                </label>
                <input
                  type="text"
                  list="openrouter-model-presets"
                  value={openrouterModel}
                  onChange={(e) => setOpenrouterModel(e.target.value)}
                  placeholder="google/gemini-2.5-flash"
                  className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-sm font-mono text-white outline-none focus:border-[#d4af37]/60"
                />
                <datalist id="openrouter-model-presets">
                  {OPENROUTER_MODEL_PRESETS.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                  Daily 12:00 AM Receipt Deletion Timezone
                </label>
                <select
                  value={receiptPurgeTimezone}
                  onChange={(e) => setReceiptPurgeTimezone(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-sm text-white outline-none focus:border-[#d4af37]/60"
                >
                  {TIMEZONE_OPTIONS.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>

              {/* Fallback OpenRouter Vision Models Chain */}
              <div className="md:col-span-2 pt-3 border-t border-[#1c1c21] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h5 className="text-xs font-semibold text-white">
                      Fallback AI Vision Models (Auto-Failover Chain)
                    </h5>
                    <p className="text-[11px] text-white/45 mt-0.5">
                      If the primary model is rate-limited, offline, or fails to parse a receipt, the verifier automatically tries each fallback model in order (#1 → #2 → #3...).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpenrouterFallbackModels([...DEFAULT_FALLBACK_MODELS])}
                    className="px-3 py-1.5 bg-[#141418] hover:bg-[#1e1e24] border border-[#2a2a32] rounded-lg text-xs text-white/70 hover:text-white shrink-0 cursor-pointer"
                  >
                    Reset Default Fallbacks
                  </button>
                </div>

                {/* Add Fallback Input + Quick Add Presets */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    list="openrouter-model-presets"
                    value={newFallbackModelInput}
                    onChange={(e) => setNewFallbackModelInput(e.target.value)}
                    placeholder="Enter OpenRouter vision model ID (e.g. openai/gpt-4o-mini)"
                    className="flex-1 px-3.5 py-2 bg-[#050505] border border-[#222] rounded-lg text-xs font-mono text-white outline-none focus:border-[#d4af37]/60"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = newFallbackModelInput.trim();
                      if (!val) return;
                      setOpenrouterFallbackModels((prev) =>
                        prev.includes(val) ? prev : [...prev, val]
                      );
                      setNewFallbackModelInput('');
                    }}
                    className="px-4 py-2 bg-[#d4af37]/15 hover:bg-[#d4af37]/25 border border-[#d4af37]/40 rounded-lg text-xs font-semibold text-[#d4af37] inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Fallback Model</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] uppercase tracking-wider text-white/35 font-semibold mr-1">
                    Quick Add:
                  </span>
                  {OPENROUTER_MODEL_PRESETS.map((preset) => {
                    const alreadyAdded = openrouterFallbackModels.includes(preset);
                    return (
                      <button
                        key={preset}
                        type="button"
                        disabled={alreadyAdded}
                        onClick={() =>
                          setOpenrouterFallbackModels((prev) =>
                            prev.includes(preset) ? prev : [...prev, preset]
                          )
                        }
                        className={`px-2.5 py-1 rounded-md text-[11px] font-mono border transition-colors cursor-pointer ${
                          alreadyAdded
                            ? 'bg-emerald-950/30 border-emerald-800/40 text-emerald-400/70 cursor-default'
                            : 'bg-[#08080a] hover:bg-[#141418] border-[#222] text-white/75 hover:text-white'
                        }`}
                      >
                        {alreadyAdded ? `✓ ${preset}` : `+ ${preset}`}
                      </button>
                    );
                  })}
                </div>

                {/* Ordered Fallback Chain List */}
                <div className="space-y-1.5">
                  {openrouterFallbackModels.map((modelId, idx) => (
                    <div
                      key={`${modelId}-${idx}`}
                      className="px-3.5 py-2 rounded-lg bg-[#050505] border border-[#1d1d22] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="px-2 py-0.5 rounded bg-[#141418] border border-[#26262e] font-mono text-[10px] text-[#d4af37] font-bold shrink-0">
                          Fallback #{idx + 1}
                        </span>
                        <span className="font-mono text-xs text-white truncate">{modelId}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() =>
                            setOpenrouterFallbackModels((prev) => {
                              if (idx === 0) return prev;
                              const copy = [...prev];
                              const temp = copy[idx - 1];
                              copy[idx - 1] = copy[idx];
                              copy[idx] = temp;
                              return copy;
                            })
                          }
                          className="px-2 py-1 rounded text-[11px] font-mono text-white/50 hover:text-white disabled:opacity-25 cursor-pointer"
                          title="Move up in priority"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={idx === openrouterFallbackModels.length - 1}
                          onClick={() =>
                            setOpenrouterFallbackModels((prev) => {
                              if (idx >= prev.length - 1) return prev;
                              const copy = [...prev];
                              const temp = copy[idx + 1];
                              copy[idx + 1] = copy[idx];
                              copy[idx] = temp;
                              return copy;
                            })
                          }
                          className="px-2 py-1 rounded text-[11px] font-mono text-white/50 hover:text-white disabled:opacity-25 cursor-pointer"
                          title="Move down in priority"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setOpenrouterFallbackModels((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="w-7 h-7 flex items-center justify-center rounded-md text-red-400/60 hover:text-red-400 hover:bg-red-950/30 cursor-pointer"
                          title="Remove fallback model"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="md:col-span-2 pt-3 border-t border-[#1c1c21]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
                  <div>
                    <h5 className="text-xs font-semibold text-white">
                      Silver &amp; Gold Packages (Client Top-Up Tiers)
                    </h5>
                    <p className="text-[11px] text-white/45 mt-0.5">
                      Clients select from these exact Silver &amp; Gold tiers. Prices and amounts are enforced on the server during checkout and auto-delivery.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setCurrencyPackages((prev) => [
                          ...prev,
                          {
                            id: `tier_${Date.now().toString(36)}`,
                            price: 200,
                            silver: 12_000_000,
                            gold: 12_000,
                            enabled: true,
                          },
                        ])
                      }
                      className="px-3 py-1.5 bg-[#d4af37]/15 hover:bg-[#d4af37]/25 border border-[#d4af37]/40 rounded-lg text-xs font-semibold text-[#d4af37] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Tier</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCurrencyPackages(DEFAULT_ADMIN_CURRENCY_PACKAGES.map((p) => ({ ...p })))
                      }
                      className="px-3 py-1.5 bg-[#141418] hover:bg-[#1e1e24] border border-[#2a2a32] rounded-lg text-xs text-white/70 hover:text-white cursor-pointer"
                    >
                      Reset Defaults
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {currencyPackages.map((pkg, idx) => (
                    <div
                      key={pkg.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center p-3 rounded-lg bg-[#050505] border border-[#1d1d22]"
                    >
                      <div className="sm:col-span-3">
                        <label className="block text-[10px] uppercase tracking-wider text-white/35 mb-1">
                          Price ({currencySymbol})
                        </label>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={pkg.price}
                          onChange={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 0);
                            setCurrencyPackages((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, price: val } : item))
                            );
                          }}
                          className="w-full px-3 py-2 bg-[#0d0d10] border border-[#222] rounded-lg text-xs font-mono text-[#d4af37] outline-none focus:border-[#d4af37]/60"
                        />
                      </div>

                      <div className="sm:col-span-4">
                        <label className="block text-[10px] uppercase tracking-wider text-white/35 mb-1">
                          Silver Amount
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="100000"
                          value={pkg.silver}
                          onChange={(e) => {
                            const val = Math.max(0, Math.trunc(Number(e.target.value) || 0));
                            setCurrencyPackages((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, silver: val } : item))
                            );
                          }}
                          className="w-full px-3 py-2 bg-[#0d0d10] border border-[#222] rounded-lg text-xs font-mono text-white outline-none focus:border-[#d4af37]/60"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[10px] uppercase tracking-wider text-white/35 mb-1">
                          Gold Amount
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="50"
                          value={pkg.gold}
                          onChange={(e) => {
                            const val = Math.max(0, Math.trunc(Number(e.target.value) || 0));
                            setCurrencyPackages((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, gold: val } : item))
                            );
                          }}
                          className="w-full px-3 py-2 bg-[#0d0d10] border border-[#222] rounded-lg text-xs font-mono text-white outline-none focus:border-[#d4af37]/60"
                        />
                      </div>

                      <div className="sm:col-span-2 flex items-center justify-end gap-1.5 pt-3 sm:pt-4">
                        <button
                          type="button"
                          onClick={() =>
                            setCurrencyPackages((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, enabled: !item.enabled } : item))
                            )
                          }
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                            pkg.enabled
                              ? 'bg-emerald-950/40 text-emerald-400 border-emerald-800/60'
                              : 'bg-[#111] text-white/40 border-[#222]'
                          }`}
                        >
                          {pkg.enabled ? 'On' : 'Off'}
                        </button>
                        {currencyPackages.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setCurrencyPackages((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="w-8 h-8 flex items-center justify-center rounded-lg text-red-400/60 hover:text-red-400 hover:bg-red-950/30 cursor-pointer"
                            title="Remove tier"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                Store Brand Name
              </label>
              <input
                type="text"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-sm text-white outline-none focus:border-[#d4af37]/60"
              />
            </div>

            <div>
              <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                Currency Symbol
              </label>
              <input
                type="text"
                value={currencySymbol}
                onChange={(e) => setCurrencySymbol(e.target.value)}
                placeholder="$ or ₱"
                className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-sm font-mono text-white outline-none focus:border-[#d4af37]/60"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                Hero Headline
              </label>
              <input
                type="text"
                value={heroHeadline}
                onChange={(e) => setHeroHeadline(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-sm text-white outline-none focus:border-[#d4af37]/60"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                Hero Subheadline
              </label>
              <textarea
                rows={2}
                value={heroSubheadline}
                onChange={(e) => setHeroSubheadline(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-sm text-white outline-none focus:border-[#d4af37]/60"
              />
            </div>

            <div>
              <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                Support Button Label
              </label>
              <input
                type="text"
                value={contactLabel}
                onChange={(e) => setContactLabel(e.target.value)}
                placeholder="Message Support"
                className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-sm text-white outline-none focus:border-[#d4af37]/60"
              />
            </div>

            <div>
              <label className="block text-[10px] uppercase tracking-wider text-white/40 mb-1.5 font-semibold">
                Support Link (Telegram @handle or https:// URL)
              </label>
              <input
                type="text"
                value={contactUrl}
                onChange={(e) => setContactUrl(e.target.value)}
                placeholder="https://t.me/yourhandle or @yourhandle"
                className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-sm text-white outline-none focus:border-[#d4af37]/60"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-[#181818] flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() => persistConfig()}
              className="px-6 py-2.5 bg-[#d4af37] hover:bg-[#c4a030] disabled:opacity-50 text-black rounded-lg text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>Save Storefront Settings</span>
            </button>
          </div>
        </div>
      )}

      {/* Receipt Image Lightbox Modal */}
      {viewingReceiptUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-2xl bg-[#111114] border border-zinc-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
              <p className="text-sm font-semibold text-white font-mono">
                Payment Receipt — {viewingReceiptRef}
              </p>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(viewingReceiptUrl);
                  setViewingReceiptUrl(null);
                }}
                className="w-9 h-9 flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                aria-label="Close receipt viewer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-black flex items-center justify-center max-h-[75vh] overflow-auto">
              <img
                src={viewingReceiptUrl}
                alt={`Payment receipt for ${viewingReceiptRef}`}
                className="max-h-[68vh] w-auto object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}

      <PaymentWorkflowSimulatorModal
        open={simulatorOpen}
        onClose={() => setSimulatorOpen(false)}
        currencySymbol={currencySymbol || '₱'}
        storeName={storeName || 'CarX Street KarloWorks'}
        onOrderRecorded={() => {
          loadAll(false);
          setSubTab('orders');
        }}
      />
    </div>
  );
}
