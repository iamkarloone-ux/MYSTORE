import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import {
  ShoppingBag,
  Search,
  Car,
  X,
  Plus,
  Minus,
  Trash2,
  Check,
  Loader2,
  ArrowRight,
  ExternalLink,
  Copy,
  Upload,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  ShieldCheck,
  SlidersHorizontal,
  Coins,
  MessageCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';

interface CurrencyPackage {
  id: string;
  price: number;
  silver: number;
  gold: number;
  enabled?: boolean;
}

interface StoreInfo {
  store_name: string;
  hero_headline: string;
  hero_subheadline: string;
  currency_symbol: string;
  contact_label: string;
  contact_url: string;
  store_enabled: boolean;
  gcash_number?: string;
  gcash_name?: string;
  gcash_qr_url?: string;
  payment_instructions?: string;
  ai_verification_enabled?: boolean;
  auto_fulfill_enabled?: boolean;
  receipt_purge_timezone?: string;
  currency_packages?: CurrencyPackage[];
}

interface StoreProfileSet {
  id: string;
  label: string;
  display_name: string;
  description: string;
  price: number;
  cover_image: string;
  gallery_images?: string[];
  vehicle_count: number;
  featured_models: string[];
}

interface StoreToolService {
  id: string;
  name: string;
  category: 'garage' | 'currency' | 'unlocks' | 'account';
  description: string;
  price: number;
}

interface SelectedInjectionCarItem {
  source_label: string;
  key: string;
  name: string;
}

interface InjectableCarSource {
  label: string;
  display_name: string;
  car_count: number;
}

interface InjectableCatalogCar {
  uid: string;
  source_label: string;
  source_name: string;
  key: string;
  name: string;
  descId: string;
  thumbnail: string | null;
  specs: {
    engine: string;
    body: string;
    transmission: string;
    suspension: string;
  };
}

interface BagItem {
  type: 'profile_set' | 'tool';
  id: string;
  name: string;
  price: number;
  quantity: number;
  subtitle?: string;
  clone_mode?: 'wipe_and_clone' | 'inject_only';
  currency_package_id?: string;
  custom_silver?: number;
  custom_gold?: number;
  selected_cars?: SelectedInjectionCarItem[];
  max_out?: boolean;
}

interface InspectedCar {
  key: string;
  name: string;
  descId: string;
  thumbnail: string | null;
  specs: {
    engine: string;
    body: string;
    transmission: string;
    suspension: string;
  };
}

interface VerifiedCarXAccount {
  email: string;
  nickname: string;
  silver: number;
  gold: number;
  car_count: number;
  level: number;
}

interface SubmittedOrder {
  id: string;
  reference: string;
  customer_name: string;
  contact_handle: string;
  carx_email: string;
  payment_method: string;
  items: { type: string; id: string; name: string; price: number; quantity: number }[];
  total: number;
  currency_symbol: string;
  status: string;
  created_at: string;
  telegram_forwarded?: boolean;
  ai_verification?: {
    status: 'validated' | 'rejected' | 'manual_review' | 'unconfigured' | 'skipped';
    recipient_number_matches?: boolean;
    detected_amount: number | null;
    detected_currency: string;
    reference_number: string;
    payment_provider: string;
    recipient_name?: string;
    recipient_number?: string;
    confidence: number;
    reason: string;
    model_used: string;
    checked_at: string;
  };
  fulfillment?: {
    status: 'completed' | 'partial' | 'failed' | 'pending' | 'not_started';
    steps: Array<{ item: string; ok: boolean; message: string }>;
    completed_at?: string;
  };
}

const CATEGORY_LABELS: Record<string, string> = {
  all: 'All Services',
  garage: 'Garage',
  currency: 'Currency & Pass',
  unlocks: 'Unlocks',
  account: 'Account',
};

const PAYMENT_OPTIONS = [
  'GCash / Local Transfer',
  'PayPal',
  'Crypto (USDT)',
  'Bank / Wise Transfer',
];

const isFerrariF40BanRiskCar = (car: { descId?: string; key?: string; name?: string }) => {
  const norm = `${car.descId || ''} ${car.key || ''} ${car.name || ''}`
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  return norm.includes('ferrarif40') || norm.includes('ferrari40');
};

export default function ClientStorePage() {
  const { user } = useAuth();
  const { success: showSuccess, error: showError } = useNotification();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [store, setStore] = useState<StoreInfo>({
    store_name: 'CarX Street KarloWorks',
    hero_headline: 'Curated CarX Street Garages & Account Services',
    hero_subheadline:
      'Verified CarX Street 1.25.0 vehicle collections, currency top-ups, and full map unlocks delivered straight to your cloud account.',
    currency_symbol: '₱',
    contact_label: 'Message Support',
    contact_url: 'https://m.me/lark.abalunan.1',
    store_enabled: true,
    gcash_number: '+63 912 396 3204',
    gcash_name: 'Karl Abalunan (KA•L A.)',
    gcash_qr_url: '',
  });
  const [profileSets, setProfileSets] = useState<StoreProfileSet[]>([]);
  const [tools, setTools] = useState<StoreToolService[]>([]);

  const [packQuery, setPackQuery] = useState('');
  const [serviceCategory, setServiceCategory] = useState<string>('all');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Shopping Bag & Checkout state
  const [bag, setBag] = useState<BagItem[]>([]);
  const [bagOpen, setBagOpen] = useState(false);
  const [justAddedKey, setJustAddedKey] = useState<string | null>(null);

  // Checkout step state: Step 1 = CarX Account, Step 2 = Payment & Receipt Upload
  const [checkoutStep, setCheckoutStep] = useState<'account' | 'payment'>('account');
  const [customerName, setCustomerName] = useState('');
  const [carxEmail, setCarxEmail] = useState('');
  const [carxPassword, setCarxPassword] = useState('');
  const [showCarxPassword, setShowCarxPassword] = useState(false);
  const [verifyingAccount, setVerifyingAccount] = useState(false);
  const [verifiedAccount, setVerifiedAccount] = useState<VerifiedCarXAccount | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);

  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_OPTIONS[0]);
  const [receiptDataUrl, setReceiptDataUrl] = useState<string | null>(null);
  const [receiptFileName, setReceiptFileName] = useState<string>('');
  const [orderNotes, setOrderNotes] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<SubmittedOrder | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [copiedGcashNumber, setCopiedGcashNumber] = useState(false);

  // Pack Vehicle & Inventory Screenshots Inspector Modal state
  const [inspectedPack, setInspectedPack] = useState<StoreProfileSet | null>(null);
  const [inspectedCars, setInspectedCars] = useState<InspectedCar[]>([]);
  const [loadingCars, setLoadingCars] = useState(false);
  const [carFilter, setCarFilter] = useState('');
  const [inspectorTab, setInspectorTab] = useState<'screenshots' | 'cars'>('screenshots');
  const [activeScreenshotIdx, setActiveScreenshotIdx] = useState<number>(0);

  // Tiered Silver & Gold Package Selector Modal state
  const [currencyModalTool, setCurrencyModalTool] = useState<StoreToolService | null>(null);
  const [selectedPackageId, setSelectedPackageId] = useState<string>('');

  // Custom Car Injection Vehicle Selector Modal state
  const [carInjectorModalTool, setCarInjectorModalTool] = useState<StoreToolService | null>(null);
  const [injectableSources, setInjectableSources] = useState<InjectableCarSource[]>([]);
  const [injectableCars, setInjectableCars] = useState<InjectableCatalogCar[]>([]);
  const [loadingInjectableCars, setLoadingInjectableCars] = useState<boolean>(false);
  const [selectedInjectionUids, setSelectedInjectionUids] = useState<string[]>([]);
  const [injectionSourceFilter, setInjectionSourceFilter] = useState<string>('all');
  const [injectionSearchQuery, setInjectionSearchQuery] = useState<string>('');
  const [injectionMaxOut, setInjectionMaxOut] = useState<boolean>(false);
  const [ferrariBanRiskAccepted, setFerrariBanRiskAccepted] = useState<boolean>(false);
  const [pendingBanRiskCar, setPendingBanRiskCar] = useState<InjectableCatalogCar | null>(null);

  // Profile Set Clone Account Setup Modal state (Account-first flow before payment)
  const [cloneModalPack, setCloneModalPack] = useState<StoreProfileSet | null>(null);
  const [selectedCloneMode, setSelectedCloneMode] = useState<'wipe_and_clone' | 'inject_only'>('wipe_and_clone');
  const [isNewCarxAccount, setIsNewCarxAccount] = useState<boolean>(false);
  const [accountConfirmedForNewClone, setAccountConfirmedForNewClone] = useState<boolean>(false);

  const fetchCatalog = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await axios.get('/api/store/catalog');
      if (res.data?.store) setStore(res.data.store);
      setProfileSets(Array.isArray(res.data?.profile_sets) ? res.data.profile_sets : []);
      setTools(Array.isArray(res.data?.tools) ? res.data.tools : []);
    } catch (err: any) {
      setLoadError(err?.response?.data?.error || 'Unable to load store catalog.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCatalog();
  }, []);

  const formatPrice = (amount: number) => {
    const num = Number(amount) || 0;
    if (num <= 0) return 'Custom Quote';
    return `${store.currency_symbol}${num.toLocaleString(undefined, {
      minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;
  };

  const currencyPackages: CurrencyPackage[] = useMemo(() => {
    const list = Array.isArray(store.currency_packages) && store.currency_packages.length > 0
      ? store.currency_packages
      : [
          { id: 'tier_30', price: 30, silver: 1_600_000, gold: 1_750, enabled: true },
          { id: 'tier_50', price: 50, silver: 2_500_000, gold: 2_900, enabled: true },
          { id: 'tier_70', price: 70, silver: 4_000_000, gold: 4_000, enabled: true },
          { id: 'tier_100', price: 100, silver: 6_000_000, gold: 6_000, enabled: true },
          { id: 'tier_135', price: 135, silver: 8_000_000, gold: 8_000, enabled: true },
          { id: 'tier_160', price: 160, silver: 10_000_000, gold: 10_000, enabled: true },
        ];
    return [...list].filter((p) => p.enabled !== false).sort((a, b) => a.price - b.price);
  }, [store.currency_packages]);

  const formatCompactSilver = (amount: number) => {
    if (amount >= 1_000_000) {
      const m = amount / 1_000_000;
      return `${Number.isInteger(m) ? m : Number(m.toFixed(1))}M`;
    }
    return amount.toLocaleString();
  };

  const formatPackageLabel = (pkg: Pick<CurrencyPackage, 'silver' | 'gold'>) => {
    const parts: string[] = [];
    if (pkg.silver > 0) parts.push(`${formatCompactSilver(pkg.silver)} Silver`);
    if (pkg.gold > 0) parts.push(`${pkg.gold.toLocaleString()} Gold`);
    return parts.join(' & ');
  };

  const selectedCurrencyPackage = useMemo(() => {
    return currencyPackages.find((p) => p.id === selectedPackageId) || currencyPackages[0] || null;
  }, [currencyPackages, selectedPackageId]);

  const openCurrencyModal = (tool: StoreToolService) => {
    const existing = bag.find((i) => i.type === 'tool' && i.id === 'currency_edit');
    if (existing?.currency_package_id && currencyPackages.some((p) => p.id === existing.currency_package_id)) {
      setSelectedPackageId(existing.currency_package_id);
    } else if (currencyPackages[0]) {
      setSelectedPackageId(currencyPackages[0].id);
    }
    setCurrencyModalTool(tool);
  };

  const handleConfirmCurrencyPackage = (openCheckout = true) => {
    if (!currencyModalTool || !selectedCurrencyPackage) return;
    const label = formatPackageLabel(selectedCurrencyPackage);
    addToBag({
      type: 'tool',
      id: currencyModalTool.id,
      name: `${currencyModalTool.name} (${label})`,
      price: selectedCurrencyPackage.price,
      subtitle: `${selectedCurrencyPackage.silver.toLocaleString()} Silver · ${selectedCurrencyPackage.gold.toLocaleString()} Gold`,
      currency_package_id: selectedCurrencyPackage.id,
      custom_silver: selectedCurrencyPackage.silver,
      custom_gold: selectedCurrencyPackage.gold,
    });
    setCurrencyModalTool(null);
    if (openCheckout) {
      setCheckoutStep(verifiedAccount || accountConfirmedForNewClone ? 'payment' : 'account');
      setBagOpen(true);
    }
  };

  const openCarInjectorModal = async (tool: StoreToolService) => {
    setCarInjectorModalTool(tool);
    setInjectionSearchQuery('');
    setPendingBanRiskCar(null);
    const existing = bag.find((i) => i.type === 'tool' && i.id === 'car_injector');
    if (existing?.selected_cars && existing.selected_cars.length > 0) {
      setSelectedInjectionUids(existing.selected_cars.map((c) => `${c.source_label}::${c.key}`));
      setInjectionMaxOut(Boolean(existing.max_out));
      const hadFerrari40 = existing.selected_cars.some((c) =>
        isFerrariF40BanRiskCar({ key: c.key, name: c.name })
      );
      setFerrariBanRiskAccepted(hadFerrari40);
    } else {
      setSelectedInjectionUids([]);
      setInjectionMaxOut(false);
      setFerrariBanRiskAccepted(false);
    }

    if (injectableCars.length === 0 && !loadingInjectableCars) {
      setLoadingInjectableCars(true);
      try {
        const res = await axios.get('/api/store/car-injection/catalog');
        const loadedSources = Array.isArray(res.data?.sources) ? res.data.sources : [];
        const loadedCars = Array.isArray(res.data?.cars) ? res.data.cars : [];
        setInjectableSources(loadedSources);
        setInjectableCars(loadedCars);
      } catch (err: any) {
        showError(
          err?.response?.data?.error || 'Unable to load injectable vehicle catalog.',
          'Catalog Notice'
        );
      } finally {
        setLoadingInjectableCars(false);
      }
    }
  };

  const filteredInjectableCars = useMemo(() => {
    const q = injectionSearchQuery.trim().toLowerCase();
    return injectableCars.filter((car) => {
      if (injectionSourceFilter !== 'all' && car.source_label !== injectionSourceFilter) {
        return false;
      }
      if (!q) return true;
      return (
        car.name.toLowerCase().includes(q) ||
        car.descId.toLowerCase().includes(q) ||
        car.key.toLowerCase().includes(q) ||
        car.source_name.toLowerCase().includes(q)
      );
    });
  }, [injectableCars, injectionSourceFilter, injectionSearchQuery]);

  const selectedBanRiskCars = useMemo(() => {
    return selectedInjectionUids
      .map((uid) => injectableCars.find((c) => c.uid === uid))
      .filter((c): c is InjectableCatalogCar => Boolean(c && isFerrariF40BanRiskCar(c)));
  }, [selectedInjectionUids, injectableCars]);

  const toggleInjectionCarUid = (car: InjectableCatalogCar) => {
    const isAlreadySelected = selectedInjectionUids.includes(car.uid);
    if (isAlreadySelected) {
      setSelectedInjectionUids((prev) => prev.filter((u) => u !== car.uid));
      return;
    }
    if (isFerrariF40BanRiskCar(car) && !ferrariBanRiskAccepted) {
      setPendingBanRiskCar(car);
      return;
    }
    setSelectedInjectionUids((prev) => [...prev, car.uid]);
  };

  const handleConfirmAddBanRiskCar = () => {
    if (!pendingBanRiskCar) return;
    setFerrariBanRiskAccepted(true);
    setSelectedInjectionUids((prev) =>
      prev.includes(pendingBanRiskCar.uid) ? prev : [...prev, pendingBanRiskCar.uid]
    );
    setPendingBanRiskCar(null);
  };

  const handleRemoveAllBanRiskCars = () => {
    const riskUids = new Set(selectedBanRiskCars.map((c) => c.uid));
    setSelectedInjectionUids((prev) => prev.filter((u) => !riskUids.has(u)));
    setFerrariBanRiskAccepted(false);
    setPendingBanRiskCar(null);
  };

  const handleSelectAllFilteredCars = () => {
    const safeVisibleUids = filteredInjectableCars
      .filter((c) => !isFerrariF40BanRiskCar(c))
      .map((c) => c.uid);
    setSelectedInjectionUids((prev) => Array.from(new Set([...prev, ...safeVisibleUids])));
  };

  const handleConfirmCarInjector = (openCheckout = true) => {
    if (!carInjectorModalTool) return;
    if (selectedBanRiskCars.length > 0 && !ferrariBanRiskAccepted) {
      showError(
        'Please acknowledge the Ferrari F40 (ferrarif40) ban-risk warning or remove it from your selection before continuing.',
        'Ban Risk Guard'
      );
      return;
    }
    const chosenCars: SelectedInjectionCarItem[] = selectedInjectionUids
      .map((uid) => {
        const matched = injectableCars.find((c) => c.uid === uid);
        if (matched) {
          return {
            source_label: matched.source_label,
            key: matched.key,
            name: matched.name,
          };
        }
        const [source_label, key] = uid.split('::');
        return { source_label: source_label || 'fb_firstsetsp1', key: key || '', name: key || '' };
      })
      .filter((c) => Boolean(c.source_label && c.key));

    if (chosenCars.length === 0) {
      showError('Please choose at least one vehicle to inject.', 'Selection Required');
      return;
    }

    const previewNames = chosenCars
      .slice(0, 3)
      .map((c) => c.name)
      .join(', ');
    const subtitle = `${chosenCars.length} Vehicle${chosenCars.length === 1 ? '' : 's'}${
      previewNames ? ` (${previewNames}${chosenCars.length > 3 ? ` +${chosenCars.length - 3} more` : ''})` : ''
    }${injectionMaxOut ? ' · Max Upgrades' : ''}`;

    addToBag({
      type: 'tool',
      id: carInjectorModalTool.id,
      name: `${carInjectorModalTool.name} (${chosenCars.length} Vehicle${chosenCars.length === 1 ? '' : 's'})`,
      price: carInjectorModalTool.price,
      subtitle,
      selected_cars: chosenCars,
      max_out: injectionMaxOut,
    });
    setCarInjectorModalTool(null);
    if (openCheckout) {
      setCheckoutStep(verifiedAccount || accountConfirmedForNewClone ? 'payment' : 'account');
      setBagOpen(true);
    }
  };

  const addToBag = (item: Omit<BagItem, 'quantity'>) => {
    const key = `${item.type}:${item.id}`;
    const isSingleReplace =
      (item.type === 'tool' && (item.id === 'currency_edit' || item.id === 'car_injector')) ||
      item.type === 'profile_set';
    setBag((prev) => {
      const existing = prev.find((i) => i.type === item.type && i.id === item.id);
      if (existing) {
        if (isSingleReplace) {
          return prev.map((i) =>
            i.type === item.type && i.id === item.id ? { ...item, quantity: 1 } : i
          );
        }
        return prev.map((i) =>
          i.type === item.type && i.id === item.id
            ? { ...i, quantity: Math.min(10, i.quantity + 1) }
            : i
        );
      }
      return [...prev, { ...item, quantity: 1 }];
    });
    setJustAddedKey(key);
    setTimeout(() => {
      setJustAddedKey((curr) => (curr === key ? null : curr));
    }, 1200);
    setConfirmedOrder(null);
  };

  const buyServiceDirectly = (tool: StoreToolService) => {
    setBag((prev) => {
      const existing = prev.find((i) => i.type === 'tool' && i.id === tool.id);
      if (existing) return prev;
      return [
        ...prev,
        {
          type: 'tool',
          id: tool.id,
          name: tool.name,
          price: tool.price,
          quantity: 1,
          subtitle: CATEGORY_LABELS[tool.category] || 'Service',
        },
      ];
    });
    setConfirmedOrder(null);
    setCheckoutStep(verifiedAccount || accountConfirmedForNewClone ? 'payment' : 'account');
    setBagOpen(true);
  };

  const openCloneSetupModal = (pack: StoreProfileSet) => {
    const existing = bag.find((i) => i.type === 'profile_set' && i.id === pack.label);
    setSelectedCloneMode(existing?.clone_mode || 'wipe_and_clone');
    setAccountError(null);
    setCloneModalPack(pack);
  };

  const commitPackToBag = (pack: StoreProfileSet, mode: 'wipe_and_clone' | 'inject_only') => {
    const modeLabel = mode === 'inject_only' ? 'Inject Cars Only' : 'Buy This Account';
    addToBag({
      type: 'profile_set',
      id: pack.label,
      name: `${pack.display_name} (${modeLabel})`,
      price: pack.price,
      subtitle: `${pack.vehicle_count} Vehicles · ${modeLabel}`,
      clone_mode: mode,
    });
  };

  const handleCloneSetupSubmit = async (e: React.FormEvent, goDirectlyToPayment = true) => {
    e.preventDefault();
    if (!cloneModalPack) return;
    setAccountError(null);

    if (!carxEmail.trim() || !carxPassword.trim() || !customerName.trim()) {
      setAccountError('Please enter your target CarX Street email, password, and your name first.');
      return;
    }

    if (isNewCarxAccount && selectedCloneMode === 'wipe_and_clone') {
      setVerifiedAccount(null);
      setAccountConfirmedForNewClone(true);
      commitPackToBag(cloneModalPack, selectedCloneMode);
      setCloneModalPack(null);
      if (goDirectlyToPayment) {
        setCheckoutStep('payment');
        setBagOpen(true);
      } else {
        showSuccess(
          `Target account (${carxEmail.trim()}) saved for ${cloneModalPack.display_name}.`,
          'Clone Account Saved'
        );
      }
      return;
    }

    setVerifyingAccount(true);
    try {
      const res = await axios.post('/api/store/verify-account', {
        carx_email: carxEmail.trim(),
        carx_password: carxPassword.trim(),
      });
      if (res.data?.valid && res.data?.account) {
        setVerifiedAccount(res.data.account);
        setAccountConfirmedForNewClone(false);
        commitPackToBag(cloneModalPack, selectedCloneMode);
        setCloneModalPack(null);
        showSuccess(`CarX account verified (${res.data.account.nickname}).`, 'Account Verified');
        if (goDirectlyToPayment) {
          setCheckoutStep('payment');
          setBagOpen(true);
        }
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        'Could not sign in to that CarX Street account. If this is a brand-new unregistered account, select "New / Fresh CarX Account" above.';
      setAccountError(msg);
      showError(msg, 'Account Check Failed');
    } finally {
      setVerifyingAccount(false);
    }
  };

  const updateBagQuantity = (type: BagItem['type'], id: string, delta: number) => {
    setBag((prev) =>
      prev
        .map((i) => (i.type === type && i.id === id ? { ...i, quantity: i.quantity + delta } : i))
        .filter((i) => i.quantity > 0)
    );
  };

  const removeBagItem = (type: BagItem['type'], id: string) => {
    setBag((prev) => prev.filter((i) => !(i.type === type && i.id === id)));
  };

  const getPackScreenshots = (pack: StoreProfileSet | null): string[] => {
    if (!pack) return [];
    const gallery = Array.isArray(pack.gallery_images) ? pack.gallery_images.filter(Boolean) : [];
    const combined = Array.from(
      new Set([
        ...(gallery.length > 0 ? gallery : []),
        ...(pack.cover_image ? [pack.cover_image] : []),
      ])
    );
    return combined;
  };

  const openPackInspector = (pack: StoreProfileSet, _initialTab?: 'screenshots' | 'cars') => {
    setInspectedPack(pack);
    setActiveScreenshotIdx(0);
  };

  const handleVerifyAccountStep = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccountError(null);
    if (!carxEmail.trim() || !carxPassword.trim() || !customerName.trim()) {
      setAccountError('Please complete your name and CarX Street account credentials.');
      return;
    }

    setVerifyingAccount(true);
    try {
      const res = await axios.post('/api/store/verify-account', {
        carx_email: carxEmail.trim(),
        carx_password: carxPassword.trim(),
      });
      if (res.data?.valid && res.data?.account) {
        setVerifiedAccount(res.data.account);
        setAccountConfirmedForNewClone(false);
        setCheckoutStep('payment');
        showSuccess(`CarX account verified (${res.data.account.nickname}).`, 'Account Verified');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.error || 'Could not verify your CarX Street account.';
      setAccountError(msg);
      showError(msg, 'Account Check Failed');
    } finally {
      setVerifyingAccount(false);
    }
  };

  const handleProceedWithoutPrecheck = () => {
    setAccountError(null);
    if (!carxEmail.trim() || !carxPassword.trim() || !customerName.trim()) {
      setAccountError('Please fill in your name, CarX email, and password first.');
      return;
    }
    setVerifiedAccount(null);
    setAccountConfirmedForNewClone(true);
    setCheckoutStep('payment');
  };

  const handleReceiptFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      showError('Please upload a PNG, JPG, or WEBP payment receipt screenshot.', 'Unsupported File');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showError('Receipt image must be smaller than 5 MB.', 'File Too Large');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setReceiptDataUrl(reader.result);
        setReceiptFileName(file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bag.length === 0) return;
    if (!receiptDataUrl) {
      showError('Please upload your payment receipt screenshot before submitting.', 'Receipt Required');
      return;
    }
    setSubmittingOrder(true);
    try {
      const res = await axios.post('/api/store/orders', {
        customer_name: customerName.trim(),
        carx_email: carxEmail.trim(),
        carx_password: carxPassword.trim(),
        payment_method: paymentMethod,
        notes: orderNotes.trim(),
        receipt_image: receiptDataUrl,
        items: bag.map((i) => ({
          type: i.type,
          id: i.id,
          quantity: i.quantity,
          ...(i.clone_mode ? { clone_mode: i.clone_mode } : {}),
          ...(i.currency_package_id ? { currency_package_id: i.currency_package_id } : {}),
          ...(i.custom_silver !== undefined ? { custom_silver: i.custom_silver } : {}),
          ...(i.custom_gold !== undefined ? { custom_gold: i.custom_gold } : {}),
          ...(i.selected_cars ? { selected_cars: i.selected_cars } : {}),
          ...(i.max_out !== undefined ? { max_out: i.max_out } : {}),
        })),
      });
      if (res.data?.order) {
        const ord: SubmittedOrder = res.data.order;
        setConfirmedOrder(ord);
        setBag([]);
        setOrderNotes('');
        setCarxPassword('');
        setReceiptDataUrl(null);
        setReceiptFileName('');
        setVerifiedAccount(null);
        setAccountConfirmedForNewClone(false);
        setCheckoutStep('account');

        if (ord.fulfillment?.status === 'completed') {
          showSuccess(
            `Payment verified by AI and order ${ord.reference} synced directly to your CarX account!`,
            'Delivery Complete'
          );
        } else if (ord.ai_verification?.status === 'validated') {
          showSuccess(`Payment verified for ${ord.reference}.`, 'Payment Validated');
        } else {
          showSuccess(`Receipt received for ${ord.reference} and forwarded to Telegram.`, 'Receipt Submitted');
        }
      }
    } catch (err: any) {
      showError(err?.response?.data?.error || 'Could not submit your order.', 'Order Failed');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const bagCount = useMemo(() => bag.reduce((sum, i) => sum + i.quantity, 0), [bag]);
  const bagSubtotal = useMemo(() => bag.reduce((sum, i) => sum + i.price * i.quantity, 0), [bag]);
  const totalVehicles = useMemo(
    () => profileSets.reduce((sum, p) => sum + (Number(p.vehicle_count) || 0), 0),
    [profileSets]
  );

  const filteredSets = useMemo(() => {
    const q = packQuery.trim().toLowerCase();
    if (!q) return profileSets;
    return profileSets.filter(
      (p) =>
        p.display_name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.featured_models.some((m) => m.toLowerCase().includes(q))
    );
  }, [profileSets, packQuery]);

  const availableCategories = useMemo(() => {
    const present = new Set(tools.map((t) => t.category));
    return ['all', ...(['garage', 'currency', 'unlocks', 'account'] as const).filter((c) => present.has(c))];
  }, [tools]);

  const filteredTools = useMemo(() => {
    if (serviceCategory === 'all') return tools;
    return tools.filter((t) => t.category === serviceCategory);
  }, [tools, serviceCategory]);

  const filteredInspectedCars = useMemo(() => {
    const q = carFilter.trim().toLowerCase();
    if (!q) return inspectedCars;
    return inspectedCars.filter(
      (c) => c.name.toLowerCase().includes(q) || c.descId.toLowerCase().includes(q)
    );
  }, [inspectedCars, carFilter]);

  const portalLink = user ? (user.role === 'admin' ? '/admin' : '/reseller') : '/login';
  const portalLabel = user ? (user.role === 'admin' ? 'Admin Panel' : 'Reseller Panel') : 'Sign In';
  const supportUrl = useMemo(() => {
    const raw = (store.contact_url || '').trim();
    if (!raw) return 'https://m.me/lark.abalunan.1';
    if (/^https?:\/\//i.test(raw)) return raw;
    return `https://${raw}`;
  }, [store.contact_url]);

  const handleCopyRef = (ref: string) => {
    navigator.clipboard?.writeText(ref).catch(() => {});
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 1800);
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 font-sans selection:bg-[#d4af37]/30 selection:text-white overflow-x-hidden">
      {/* Top Bar: Responsive 3-Zone Header */}
      <header className="sticky top-0 z-40 bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Single-element brand wordmark (truncates gracefully on narrow phones) */}
          <a
            href="#top"
            className="font-serif text-base sm:text-xl font-semibold tracking-tight text-white truncate min-w-0"
          >
            {store.store_name}
          </a>

          {/* Zone 2: Clean single-line navigation links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-400">
            <a
              href="#collections"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Profile Sets
            </a>
            <a
              href="#services"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Services
            </a>
            <a
              href="#process"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href={supportUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <MessageCircle className="w-4 h-4 text-[#d4af37]" />
              <span>Help</span>
            </a>
            <button
              type="button"
              onClick={() => setBagOpen(true)}
              className="inline-flex items-center gap-2 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4 text-[#d4af37]" />
              <span className="tabular-nums">Bag ({bagCount})</span>
            </button>
          </nav>

          {/* Zone 3: Responsive mobile & desktop actions */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <a
              href={supportUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="Help on Messenger"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs font-medium text-zinc-200 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#d4af37]" />
              <span className="hidden xs:inline sm:inline">Help</span>
            </a>
            <button
              type="button"
              onClick={() => setBagOpen(true)}
              className="md:hidden inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-zinc-200 bg-zinc-900/60 border border-zinc-800 rounded-lg whitespace-nowrap shrink-0"
              aria-label="Open order bag"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-[#d4af37]" />
              <span className="tabular-nums">{bagCount}</span>
            </button>
            <Link
              to={portalLink}
              className="px-2.5 sm:px-4 py-2 text-xs font-semibold text-zinc-950 bg-[#d4af37] hover:bg-[#e0bd4c] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {portalLabel}
            </Link>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Section 1: Editorial Storefront Hero */}
        <section className="border-b border-zinc-800/70">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-10 items-stretch">
            <div className="lg:col-span-5 flex flex-col justify-between gap-8">
              <div className="space-y-4 sm:space-y-5">
                <p className="text-xs font-medium tracking-wide text-zinc-400">
                  CarX Street 1.25.0 <span aria-hidden="true" className="mx-1.5">·</span> Verified Cloud Delivery
                </p>
                <h1 className="font-serif text-3xl sm:text-5xl font-semibold tracking-tight text-white leading-[1.12] [text-wrap:balance]">
                  {store.hero_headline}
                </h1>
                <p className="text-sm sm:text-base text-zinc-400 leading-relaxed max-w-lg">
                  {store.hero_subheadline}
                </p>

                <div className="pt-2 flex flex-wrap items-center gap-4 sm:gap-5">
                  <a
                    href="#collections"
                    className="inline-flex items-center gap-2 px-5 sm:px-6 py-3 bg-[#d4af37] hover:bg-[#e0bd4c] text-zinc-950 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Browse Collections</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                  <a
                    href="#services"
                    className="text-sm font-medium text-zinc-300 hover:text-white underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0"
                  >
                    Explore Services
                  </a>
                </div>
              </div>

              <div className="pt-6 border-t border-zinc-800/80 grid grid-cols-3 gap-3 sm:gap-6">
                <div>
                  <p className="font-mono text-xl sm:text-2xl font-semibold text-white tabular-nums">
                    {profileSets.length}
                  </p>
                  <p className="text-xs text-zinc-500 mt-1">Active Packs</p>
                </div>
                <div>
                  <p className="font-mono text-xl sm:text-2xl font-semibold text-white tabular-nums">
                    {totalVehicles}
                  </p>
                  <p className="text-xs text-zinc-500 mt-1">Curated Vehicles</p>
                </div>
                <div>
                  <p className="font-mono text-xl sm:text-2xl font-semibold text-white tabular-nums">
                    {tools.length}
                  </p>
                  <p className="text-xs text-zinc-500 mt-1">Account Services</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 relative min-h-[240px] sm:min-h-[380px] rounded-xl overflow-hidden bg-[#131316] border border-zinc-800/80">
              {!failedImages['hero'] ? (
                <img
                  src="/assets/store/store_hero_garage.jpg"
                  alt="Curated CarX Street collector garage"
                  referrerPolicy="no-referrer"
                  onError={() => setFailedImages((prev) => ({ ...prev, hero: true }))}
                  className="w-full h-full lg:h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-zinc-900 to-zinc-950 p-10 text-center">
                  <Car className="w-12 h-12 text-[#d4af37]/60 mb-3" />
                  <p className="font-serif text-xl text-zinc-200">{store.store_name}</p>
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/85 via-black/45 to-transparent pointer-events-none" />
              <div className="absolute bottom-4 sm:bottom-5 left-4 sm:left-6 right-4 sm:right-6 flex flex-wrap items-end justify-between gap-2 sm:gap-4">
                <p className="text-xs text-zinc-300">
                  Direct CarX Cloud Sync <span aria-hidden="true" className="mx-1.5">·</span> Zero Local File Hassle
                </p>
                {supportUrl && (
                  <a
                    href={supportUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#d4af37] hover:text-[#e6c456] transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>{store.contact_label || 'Help & Messenger'}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Store Paused Notice */}
        {!loading && !store.store_enabled && (
          <section className="max-w-7xl mx-auto px-6 py-20 text-center">
            <h2 className="font-serif text-3xl text-white mb-3">Storefront Temporarily Paused</h2>
            <p className="text-sm text-zinc-400 max-w-md mx-auto">
              New client orders are currently paused while our catalog is being updated. Please check back shortly or contact our team directly.
            </p>
          </section>
        )}

        {/* Loading / Error State */}
        {loading && (
          <section className="max-w-7xl mx-auto px-6 py-24 flex flex-col items-center justify-center gap-3 text-zinc-400">
            <Loader2 className="w-6 h-6 animate-spin text-[#d4af37]" />
            <p className="text-sm">Loading curated catalog...</p>
          </section>
        )}

        {!loading && loadError && (
          <section className="max-w-7xl mx-auto px-6 py-20 text-center space-y-4">
            <p className="text-sm text-red-400">{loadError}</p>
            <button
              type="button"
              onClick={fetchCatalog}
              className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-medium rounded-lg transition-colors"
            >
              Retry Loading
            </button>
          </section>
        )}

        {/* Section 2: Featured Profile Sets Collection */}
        {!loading && !loadError && store.store_enabled && (
          <section id="collections" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16 border-b border-zinc-800/70">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
              <div>
                <p className="text-xs text-zinc-500 mb-2">Garage Collections</p>
                <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-white tracking-tight">
                  Available Profile Sets
                </h2>
              </div>

              {profileSets.length > 0 && (
                <div className="relative w-full md:w-72">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={packQuery}
                    onChange={(e) => setPackQuery(e.target.value)}
                    placeholder="Search account or car model..."
                    className="w-full pl-10 pr-4 py-2.5 bg-[#131316] border border-zinc-800 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-[#d4af37]/60 transition-colors"
                  />
                </div>
              )}
            </div>

            {profileSets.length === 0 ? (
              <div className="py-14 text-center border border-zinc-800/70 rounded-xl bg-[#111114]">
                <p className="text-sm text-zinc-400">
                  No accounts are currently listed in the storefront.
                </p>
              </div>
            ) : filteredSets.length === 0 ? (
              <div className="py-14 text-center border border-zinc-800/70 rounded-xl bg-[#111114]">
                <p className="text-sm text-zinc-400">
                  No accounts match &ldquo;{packQuery}&rdquo;.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-7">
                {filteredSets.map((pack) => {
                  const key = `profile_set:${pack.label}`;
                  const added = justAddedKey === key;
                  const imgFailed = failedImages[pack.label];

                  const packShots = getPackScreenshots(pack);
                  const customPhotoCount = Array.isArray(pack.gallery_images) ? pack.gallery_images.length : 0;

                  return (
                    <article
                      key={pack.id || pack.label}
                      className="group bg-[#131316] border border-zinc-800/80 rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5"
                    >
                      <div
                        onClick={() => openPackInspector(pack, 'screenshots')}
                        className="aspect-[4/3] w-full bg-[#0d0d10] overflow-hidden relative cursor-pointer"
                      >
                        {!imgFailed && pack.cover_image ? (
                          <img
                            src={pack.cover_image}
                            alt={pack.display_name}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImages((prev) => ({ ...prev, [pack.label]: true }))
                            }
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-zinc-900 to-zinc-950 p-6 text-center">
                            <Car className="w-10 h-10 text-[#d4af37]/50 mb-2" />
                            <span className="text-xs text-zinc-500">{pack.display_name}</span>
                          </div>
                        )}
                        {packShots.length > 0 && (
                          <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-md bg-black/80 backdrop-blur-sm border border-zinc-700/80 text-[11px] font-medium text-zinc-200 flex items-center gap-1.5">
                            <Eye className="w-3.5 h-3.5 text-[#d4af37]" />
                            <span>
                              {customPhotoCount > 1
                                ? `${customPhotoCount} Inventory Photos`
                                : 'View Inventory'}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-5">
                        <div className="space-y-2.5">
                          <div className="flex items-center gap-2 text-xs text-zinc-400 tabular-nums">
                            <span>{pack.vehicle_count} Vehicles</span>
                            <span aria-hidden="true">·</span>
                            <span>CarX 1.25.0</span>
                          </div>
                          <h3 className="text-base font-semibold text-white leading-snug">
                            {pack.display_name}
                          </h3>
                          <p className="text-sm text-zinc-400 leading-relaxed line-clamp-2">
                            {pack.description}
                          </p>
                          {pack.featured_models.length > 0 && (
                            <p className="text-xs text-zinc-500 truncate">
                              Includes {pack.featured_models.join(', ')}
                            </p>
                          )}
                        </div>

                        <div className="pt-4 border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-2.5">
                          <span className="font-mono text-base font-semibold text-white tabular-nums">
                            {formatPrice(pack.price)}
                          </span>

                          <div className="flex flex-wrap items-center gap-2 ml-auto">
                            <button
                              type="button"
                              onClick={() => openPackInspector(pack)}
                              className="px-3 py-2 text-xs font-medium text-zinc-300 hover:text-white border border-zinc-700/80 hover:border-zinc-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              View Inventory
                            </button>
                            <button
                              type="button"
                              onClick={() => openCloneSetupModal(pack)}
                              className="px-3.5 py-2 text-xs font-semibold text-zinc-950 bg-[#d4af37] hover:bg-[#e0bd4c] rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {added ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Account Set</span>
                                </>
                              ) : (
                                <>
                                  <span>Buy This Account</span>
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Section 3: Account Services & Tools */}
        {!loading && !loadError && store.store_enabled && tools.length > 0 && (
          <section id="services" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16 border-b border-zinc-800/70">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
              <div>
                <p className="text-xs text-zinc-500 mb-2">Individual Modifications</p>
                <h2 className="font-serif text-3xl font-semibold text-white tracking-tight">
                  Account Services &amp; Tools
                </h2>
              </div>

              {availableCategories.length > 2 && (
                <div className="flex items-center gap-1 p-1 bg-[#131316] border border-zinc-800/80 rounded-lg overflow-x-auto">
                  {availableCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setServiceCategory(cat)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        serviceCategory === cat
                          ? 'bg-[#d4af37] text-zinc-950 font-semibold'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {CATEGORY_LABELS[cat] || cat}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredTools.map((tool) => {
                const key = `tool:${tool.id}`;
                const added = justAddedKey === key;
                const isCustomCurrency = tool.id === 'currency_edit';
                const isCarInjector = tool.id === 'car_injector';
                const existingBagItem = bag.find((i) => i.type === 'tool' && i.id === tool.id);

                return (
                  <div
                    key={tool.id}
                    className="bg-[#131316] border border-zinc-800/80 rounded-xl p-6 flex flex-col justify-between gap-5 transition-transform duration-200 hover:-translate-y-0.5"
                  >
                    <div className="space-y-2.5">
                      <p className="text-xs text-zinc-500">
                        {CATEGORY_LABELS[tool.category] || 'Service'} <span aria-hidden="true" className="mx-1">·</span>{' '}
                        {isCustomCurrency
                          ? `${currencyPackages.length} Packages`
                          : isCarInjector
                          ? 'Choose Your Cars'
                          : 'Cloud Sync'}
                      </p>
                      <h3 className="text-base font-semibold text-white">{tool.name}</h3>
                      <p className="text-sm text-zinc-400 leading-relaxed">{tool.description}</p>
                      {isCustomCurrency && currencyPackages.length > 0 && (
                        <p className="text-xs font-mono text-zinc-500 tabular-nums pt-1">
                          {formatCompactSilver(currencyPackages[0].silver)}–{formatCompactSilver(currencyPackages[currencyPackages.length - 1].silver)} Silver ·{' '}
                          {currencyPackages[0].gold.toLocaleString()}–{currencyPackages[currencyPackages.length - 1].gold.toLocaleString()} Gold
                        </p>
                      )}
                      {isCarInjector && existingBagItem?.selected_cars && existingBagItem.selected_cars.length > 0 && (
                        <p className="text-xs font-mono text-[#d4af37] tabular-nums pt-1">
                          {existingBagItem.selected_cars.length} vehicle(s) selected in bag
                        </p>
                      )}
                    </div>

                    <div className="pt-4 border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-2.5">
                      {!isCustomCurrency && (
                        <span className="font-mono text-base font-semibold text-white tabular-nums">
                          {formatPrice(tool.price)}
                        </span>
                      )}
                      {isCustomCurrency ? (
                        <button
                          type="button"
                          onClick={() => openCurrencyModal(tool)}
                          className="ml-auto px-4 py-2 text-xs font-semibold text-zinc-950 bg-[#d4af37] hover:bg-[#e0bd4c] rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>Select &amp; Buy</span>
                        </button>
                      ) : isCarInjector ? (
                        <button
                          type="button"
                          onClick={() => openCarInjectorModal(tool)}
                          className="ml-auto px-4 py-2 text-xs font-semibold text-zinc-950 bg-[#d4af37] hover:bg-[#e0bd4c] rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Car className="w-3.5 h-3.5" />
                          <span>
                            {existingBagItem?.selected_cars?.length
                              ? `Edit Cars (${existingBagItem.selected_cars.length})`
                              : 'Choose Vehicles'}
                          </span>
                        </button>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 ml-auto shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              addToBag({
                                type: 'tool',
                                id: tool.id,
                                name: tool.name,
                                price: tool.price,
                                subtitle: CATEGORY_LABELS[tool.category] || 'Service',
                              })
                            }
                            className="px-3 py-2 text-xs font-medium text-zinc-300 hover:text-white border border-zinc-700/80 hover:border-zinc-500 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {added ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span>Added</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" />
                                <span>Add to Bag</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => buyServiceDirectly(tool)}
                            className="px-3.5 py-2 text-xs font-semibold text-zinc-950 bg-[#d4af37] hover:bg-[#e0bd4c] rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <span>Buy Now</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Section 4: How Delivery Works */}
        <section id="process" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
          <div className="mb-10">
            <p className="text-xs text-zinc-500 mb-2">Fulfillment</p>
            <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-white tracking-tight">
              How Delivery Works
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 sm:gap-10 pt-4 border-t border-zinc-800/80">
            <div className="space-y-2.5">
              <p className="font-mono text-xs text-[#d4af37] tabular-nums">01.</p>
              <h3 className="text-base font-semibold text-white">Verify Your CarX Account First</h3>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Add your desired packs or services to your bag, then enter your CarX Street account so we confirm it is ready before you pay.
              </p>
            </div>
            <div className="space-y-2.5">
              <p className="font-mono text-xs text-[#d4af37] tabular-nums">02.</p>
              <h3 className="text-base font-semibold text-white">Send Payment &amp; Upload Receipt</h3>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Transfer the exact order total and upload your payment screenshot. Receipts are forwarded to Telegram and automatically deleted daily at 12:00 AM.
              </p>
            </div>
            <div className="space-y-2.5">
              <p className="font-mono text-xs text-[#d4af37] tabular-nums">03.</p>
              <h3 className="text-base font-semibold text-white">AI Check &amp; Automatic Account Sync</h3>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Our AI checks your receipt against the order price. Once validated, the website automatically delivers your cars and unlocks straight to CarX cloud.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer (extra bottom clearance on mobile so floating button never overlaps) */}
      <footer className="border-t border-zinc-800/80 bg-[#070709] pb-20 sm:pb-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500 text-center sm:text-left">
          <p className="leading-relaxed">
            {store.store_name} <span aria-hidden="true" className="mx-1.5">·</span> CarX Street 1.25.0 Client Store
          </p>
          <div className="flex flex-wrap items-center justify-center gap-5 sm:gap-6">
            {supportUrl && (
              <a
                href={supportUrl}
                target="_blank"
                rel="noreferrer"
                className="text-zinc-400 hover:text-white transition-colors inline-flex items-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5 text-[#d4af37]" />
                <span>{store.contact_label || 'Help'}</span>
              </a>
            )}
            <Link to={portalLink} className="text-zinc-400 hover:text-white transition-colors">
              {user ? portalLabel : 'Staff Login'}
            </Link>
          </div>
        </div>
      </footer>

      {/* Pack Inventory Screenshots & Vehicle Inspector Modal */}
      {inspectedPack && (() => {
        const packScreenshots = getPackScreenshots(inspectedPack);
        const safeActiveIdx = packScreenshots.length > 0
          ? Math.min(activeScreenshotIdx, packScreenshots.length - 1)
          : 0;
        const currentScreenshot = packScreenshots[safeActiveIdx] || inspectedPack.cover_image;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <div className="w-full max-w-4xl max-h-[88vh] bg-[#111114] border border-zinc-800 rounded-xl overflow-hidden flex flex-col">
              <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="font-serif text-xl font-semibold text-white truncate">
                    {inspectedPack.display_name}
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                    {packScreenshots.length} Inventory Photo{packScreenshots.length === 1 ? '' : 's'}
                    <span aria-hidden="true" className="mx-1.5">·</span>
                    {inspectedPack.vehicle_count} Vehicles
                    <span aria-hidden="true" className="mx-1.5">·</span>
                    {formatPrice(inspectedPack.price)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedPack(null)}
                  className="w-10 h-10 flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                  aria-label="Close inventory inspector"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Inventory Photos Header Bar */}
              <div className="px-4 sm:px-6 py-3 border-b border-zinc-800/80 flex flex-wrap items-center justify-between gap-3 bg-[#0c0c0f]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#d4af37] text-zinc-950">
                    Inventory Photos ({packScreenshots.length})
                  </span>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                {packScreenshots.length === 0 ? (
                  <div className="py-16 text-center space-y-2">
                    <p className="text-sm text-zinc-400">No inventory screenshots uploaded for this account yet.</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Main Featured Inventory Screenshot */}
                    <div className="relative rounded-xl overflow-hidden bg-black border border-zinc-800 aspect-[16/9] flex items-center justify-center">
                      <img
                        src={currentScreenshot}
                        alt={`${inspectedPack.display_name} screenshot ${safeActiveIdx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                      {packScreenshots.length > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setActiveScreenshotIdx((prev) =>
                                prev <= 0 ? packScreenshots.length - 1 : prev - 1
                              )
                            }
                            className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg bg-black/75 hover:bg-black text-white border border-zinc-700 flex items-center justify-center transition-colors cursor-pointer"
                            aria-label="Previous screenshot"
                          >
                            <ArrowLeft className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setActiveScreenshotIdx((prev) =>
                                prev >= packScreenshots.length - 1 ? 0 : prev + 1
                              )
                            }
                            className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg bg-black/75 hover:bg-black text-white border border-zinc-700 flex items-center justify-center transition-colors cursor-pointer"
                            aria-label="Next screenshot"
                          >
                            <ArrowRight className="w-4 h-4" />
                          </button>
                          <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded bg-black/80 border border-zinc-700 text-xs font-mono text-zinc-200">
                            {safeActiveIdx + 1} / {packScreenshots.length}
                          </div>
                        </>
                      )}
                    </div>

                    {/* Thumbnail Strip */}
                    {packScreenshots.length > 1 && (
                      <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2.5">
                        {packScreenshots.map((imgUrl, idx) => (
                          <button
                            key={`${imgUrl}-${idx}`}
                            type="button"
                            onClick={() => setActiveScreenshotIdx(idx)}
                            className={`relative aspect-[16/10] rounded-lg overflow-hidden border transition-all cursor-pointer ${
                              idx === safeActiveIdx
                                ? 'border-[#d4af37] ring-2 ring-[#d4af37]/40'
                                : 'border-zinc-800 opacity-60 hover:opacity-100'
                            }`}
                          >
                            <img
                              src={imgUrl}
                              alt={`Inventory thumbnail ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="px-6 py-4 border-t border-zinc-800 flex items-center justify-between gap-4 bg-[#0d0d10]">
                <span className="font-mono text-base font-semibold text-white tabular-nums">
                  {formatPrice(inspectedPack.price)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const packToClone = inspectedPack;
                    setInspectedPack(null);
                    openCloneSetupModal(packToClone);
                  }}
                  className="px-5 py-2.5 bg-[#d4af37] hover:bg-[#e0bd4c] text-zinc-950 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Buy This Account</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Shopping Bag & Checkout Slide-Over Drawer */}
      {bagOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-md bg-[#111114] border-l border-zinc-800 h-full flex flex-col">
            <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between">
              <div>
                <h3 className="font-serif text-xl font-semibold text-white">Order Bag</h3>
                <p className="text-xs text-zinc-400 tabular-nums">{bagCount} item(s) selected</p>
              </div>
              <button
                type="button"
                onClick={() => setBagOpen(false)}
                className="w-10 h-10 flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                aria-label="Close order bag"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {confirmedOrder ? (
                <div className="space-y-5">
                  <div
                    className={`p-5 rounded-xl border space-y-3 ${
                      confirmedOrder.fulfillment?.status === 'completed'
                        ? 'bg-emerald-950/30 border-emerald-800/50'
                        : confirmedOrder.ai_verification?.status === 'rejected'
                        ? 'bg-amber-950/25 border-amber-800/50'
                        : 'bg-[#16161a] border-zinc-800'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-xs font-semibold ${
                          confirmedOrder.fulfillment?.status === 'completed'
                            ? 'text-emerald-400'
                            : confirmedOrder.ai_verification?.status === 'rejected'
                            ? 'text-amber-400'
                            : 'text-[#d4af37]'
                        }`}
                      >
                        {confirmedOrder.fulfillment?.status === 'completed'
                          ? 'Payment Verified & Delivered'
                          : confirmedOrder.ai_verification?.status === 'validated'
                          ? 'Payment Verified — Syncing'
                          : confirmedOrder.ai_verification?.status === 'rejected'
                          ? 'Needs Admin Review'
                          : 'Receipt Received'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyRef(confirmedOrder.reference)}
                        className="inline-flex items-center gap-1.5 text-xs font-mono text-zinc-300 hover:text-white cursor-pointer"
                      >
                        <span>{confirmedOrder.reference}</span>
                        {copiedRef ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <h4 className="font-serif text-xl text-white">
                      Order {confirmedOrder.reference}
                    </h4>
                    <p className="text-xs text-zinc-300 leading-relaxed">
                      {confirmedOrder.fulfillment?.status === 'completed'
                        ? `Your payment receipt passed AI verification and your CarX Street account (${confirmedOrder.carx_email}) has been updated automatically.`
                        : 'Your payment receipt has been forwarded to our team on Telegram for review.'}
                    </p>
                  </div>

                  {/* AI Receipt Check Summary */}
                  {confirmedOrder.ai_verification && (
                    <div className="p-4 rounded-xl bg-[#0c0c0f] border border-zinc-800/90 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-zinc-300 inline-flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-[#d4af37]" />
                          AI Payment Check
                        </span>
                        <span
                          className={`font-mono uppercase text-[11px] font-semibold ${
                            confirmedOrder.ai_verification.status === 'validated'
                              ? 'text-emerald-400'
                              : confirmedOrder.ai_verification.status === 'rejected'
                              ? 'text-amber-400'
                              : 'text-zinc-400'
                          }`}
                        >
                          {confirmedOrder.ai_verification.status.replace('_', ' ')}
                        </span>
                      </div>
                      {confirmedOrder.ai_verification.detected_amount !== null && (
                        <p className="text-xs text-zinc-400 font-mono">
                          Detected Amount: {confirmedOrder.ai_verification.detected_currency || confirmedOrder.currency_symbol}
                          {confirmedOrder.ai_verification.detected_amount}
                          {confirmedOrder.ai_verification.reference_number
                            ? ` · Ref ${confirmedOrder.ai_verification.reference_number}`
                            : ''}
                        </p>
                      )}
                      {(confirmedOrder.ai_verification.recipient_number ||
                        confirmedOrder.ai_verification.recipient_name) && (
                        <p className="text-xs text-zinc-400 font-mono">
                          Sent To: {confirmedOrder.ai_verification.recipient_number || store.gcash_number}
                          {confirmedOrder.ai_verification.recipient_name
                            ? ` (${confirmedOrder.ai_verification.recipient_name})`
                            : ''}
                        </p>
                      )}
                      <p className="text-xs text-zinc-400 leading-relaxed">
                        {confirmedOrder.ai_verification.reason}
                      </p>
                    </div>
                  )}

                  {/* Automated CarX Account Fulfillment Steps */}
                  {confirmedOrder.fulfillment && confirmedOrder.fulfillment.steps.length > 0 && (
                    <div className="p-4 rounded-xl bg-[#0c0c0f] border border-zinc-800/90 space-y-2.5">
                      <p className="text-xs font-semibold text-zinc-300">Account Delivery Log</p>
                      <div className="space-y-2">
                        {confirmedOrder.fulfillment.steps.map((st, idx) => (
                          <div key={idx} className="flex items-start gap-2 text-xs">
                            {st.ok ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                            ) : (
                              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                            )}
                            <div>
                              <p className="text-white font-medium">{st.item}</p>
                              <p className="text-zinc-400">{st.message}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="border-t border-zinc-800 pt-4 space-y-2.5">
                    <p className="text-xs font-medium text-zinc-400">Order Summary</p>
                    {confirmedOrder.items.map((item, idx) => (
                      <div key={idx} className="flex justify-between text-sm">
                        <span className="text-zinc-300">
                          {item.name} × {item.quantity}
                        </span>
                        <span className="font-mono text-white tabular-nums">
                          {confirmedOrder.currency_symbol}
                          {(item.price * item.quantity).toLocaleString()}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between pt-3 border-t border-zinc-800 text-sm font-semibold">
                      <span className="text-white">Total</span>
                      <span className="font-mono text-[#d4af37] tabular-nums">
                        {confirmedOrder.currency_symbol}
                        {confirmedOrder.total.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {supportUrl && (
                    <a
                      href={supportUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full py-2.5 px-4 bg-[#d4af37] hover:bg-[#e0bd4c] text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <span>{store.contact_label || 'Help on Messenger'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              ) : bag.length === 0 ? (
                <div className="py-16 text-center space-y-3">
                  <ShoppingBag className="w-9 h-9 text-zinc-700 mx-auto" />
                  <p className="text-sm text-zinc-400">Your order bag is empty.</p>
                  <p className="text-xs text-zinc-500">
                    Add a profile set or account service to begin checkout.
                  </p>
                </div>
              ) : (
                <>
                  {/* Step Progress Indicator */}
                  <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-[#09090b] border border-zinc-800/80 text-xs">
                    <button
                      type="button"
                      onClick={() => setCheckoutStep('account')}
                      className={`py-2 px-3 rounded-md font-medium transition-colors cursor-pointer ${
                        checkoutStep === 'account'
                          ? 'bg-[#d4af37] text-zinc-950 font-semibold'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      1. CarX Account
                    </button>
                    <button
                      type="button"
                      disabled={
                        !carxEmail.trim() ||
                        !carxPassword.trim() ||
                        !customerName.trim() ||
                        (!verifiedAccount && !accountConfirmedForNewClone)
                      }
                      onClick={() => setCheckoutStep('payment')}
                      className={`py-2 px-3 rounded-md font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        checkoutStep === 'payment'
                          ? 'bg-[#d4af37] text-zinc-950 font-semibold'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      2. Payment &amp; Receipt
                    </button>
                  </div>

                  {/* Selected Items Summary */}
                  <div className="divide-y divide-zinc-800/80 border-b border-zinc-800/80 pb-3">
                    {bag.map((item) => {
                      const currencyTool =
                        item.type === 'tool' && item.id === 'currency_edit'
                          ? tools.find((t) => t.id === 'currency_edit')
                          : undefined;
                      const carInjectorTool =
                        item.type === 'tool' && item.id === 'car_injector'
                          ? tools.find((t) => t.id === 'car_injector')
                          : undefined;
                      const profilePack =
                        item.type === 'profile_set'
                          ? profileSets.find((p) => p.label === item.id)
                          : undefined;
                      return (
                        <div key={`${item.type}:${item.id}`} className="py-3 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-white truncate">{item.name}</p>
                            <p className="text-xs text-zinc-500 mt-0.5">
                              {item.subtitle || (item.type === 'profile_set' ? 'Profile Set' : 'Service')} ·{' '}
                              <span className="font-mono tabular-nums">{formatPrice(item.price)}</span>
                            </p>
                            {item.type === 'profile_set' && carxEmail.trim() && (
                              <p className="text-[11px] text-emerald-400/90 font-mono truncate mt-0.5">
                                Target Account: {carxEmail.trim()}
                              </p>
                            )}
                            {profilePack && (
                              <button
                                type="button"
                                onClick={() => openCloneSetupModal(profilePack)}
                                className="mt-1 text-[11px] font-medium text-[#d4af37] hover:text-[#e8c658] cursor-pointer"
                              >
                                Edit Target Account
                              </button>
                            )}
                            {currencyTool && (
                              <button
                                type="button"
                                onClick={() => openCurrencyModal(currencyTool)}
                                className="mt-1 text-[11px] font-medium text-[#d4af37] hover:text-[#e8c658] cursor-pointer"
                              >
                                Change Package
                              </button>
                            )}
                            {carInjectorTool && (
                              <button
                                type="button"
                                onClick={() => openCarInjectorModal(carInjectorTool)}
                                className="mt-1 text-[11px] font-medium text-[#d4af37] hover:text-[#e8c658] cursor-pointer"
                              >
                                Edit Selected Vehicles ({item.selected_cars?.length || 0})
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                          {item.type !== 'profile_set' && item.id !== 'car_injector' && (
                            <div className="flex items-center border border-zinc-800 rounded-md bg-[#09090b]">
                              <button
                                type="button"
                                onClick={() => updateBagQuantity(item.type, item.id, -1)}
                                className="w-7 h-7 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
                                aria-label="Decrease quantity"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="w-6 text-center text-xs font-mono text-white tabular-nums">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateBagQuantity(item.type, item.id, 1)}
                                className="w-7 h-7 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
                                aria-label="Increase quantity"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => removeBagItem(item.type, item.id)}
                            className="w-7 h-7 flex items-center justify-center text-zinc-500 hover:text-red-400 cursor-pointer"
                            aria-label="Remove item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between text-sm">
                    <span className="text-zinc-400">Exact Total Due</span>
                    <span className="font-mono text-lg font-semibold text-[#d4af37] tabular-nums">
                      {formatPrice(bagSubtotal)}
                    </span>
                  </div>

                  {/* STEP 1: CLIENT CARX ACCOUNT FIRST */}
                  {checkoutStep === 'account' ? (
                    <form id="store-account-form" onSubmit={handleVerifyAccountStep} className="space-y-4 pt-1">
                      <p className="text-xs text-zinc-400 leading-relaxed">
                        First, enter your CarX Street account so we verify your profile before you send payment. Your password is only used for delivery and is never stored.
                      </p>

                      {accountError && (
                        <div className="p-3 rounded-lg bg-red-950/30 border border-red-900/50 text-xs text-red-300">
                          {accountError}
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                          CarX Street Email
                        </label>
                        <input
                          type="email"
                          required
                          value={carxEmail}
                          onChange={(e) => {
                            setCarxEmail(e.target.value);
                            setVerifiedAccount(null);
                            setAccountConfirmedForNewClone(false);
                          }}
                          placeholder="your-carx@email.com"
                          className="w-full px-3.5 py-2.5 bg-[#09090b] border border-zinc-800 rounded-lg text-sm text-white placeholder:text-zinc-600 outline-none focus:border-[#d4af37]/60"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                          CarX Street Password
                        </label>
                        <div className="relative">
                          <input
                            type={showCarxPassword ? 'text' : 'password'}
                            required
                            value={carxPassword}
                            onChange={(e) => {
                              setCarxPassword(e.target.value);
                              setVerifiedAccount(null);
                              setAccountConfirmedForNewClone(false);
                            }}
                            placeholder="Enter CarX account password"
                            className="w-full pl-3.5 pr-10 py-2.5 bg-[#09090b] border border-zinc-800 rounded-lg text-sm text-white placeholder:text-zinc-600 outline-none focus:border-[#d4af37]/60"
                          />
                          <button
                            type="button"
                            onClick={() => setShowCarxPassword((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                            aria-label="Toggle password visibility"
                          >
                            {showCarxPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                          Your Name
                        </label>
                        <input
                          type="text"
                          required
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder="Alex Rivera"
                          className="w-full px-3.5 py-2.5 bg-[#09090b] border border-zinc-800 rounded-lg text-sm text-white placeholder:text-zinc-600 outline-none focus:border-[#d4af37]/60"
                        />
                      </div>

                      {bag.some(
                        (i) =>
                          (i.type === 'tool' && i.id === 'wipe_and_clone') ||
                          (i.type === 'profile_set' && i.clone_mode !== 'inject_only')
                      ) && (
                        <button
                          type="button"
                          onClick={handleProceedWithoutPrecheck}
                          className="w-full text-center text-xs text-zinc-400 hover:text-[#d4af37] underline underline-offset-4 cursor-pointer"
                        >
                          Creating a brand-new CarX account? Continue to Payment
                        </button>
                      )}
                    </form>
                  ) : (
                    /* STEP 2: SEND PAYMENT & UPLOAD RECEIPT */
                    <form id="store-checkout-form" onSubmit={handlePlaceOrder} className="space-y-4 pt-1">
                      <div className="p-3.5 rounded-lg bg-[#09090b] border border-zinc-800 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-emerald-400">
                            {verifiedAccount ? `Verified: ${verifiedAccount.nickname}` : 'Target CarX Account'}
                          </p>
                          <p className="text-xs text-zinc-400 font-mono truncate">{carxEmail}</p>
                          {verifiedAccount && (
                            <p className="text-[11px] text-zinc-500 font-mono mt-0.5 tabular-nums">
                              {verifiedAccount.car_count} Cars · Lv.{verifiedAccount.level}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setCheckoutStep('account')}
                          className="text-xs text-zinc-400 hover:text-white inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          Edit
                        </button>
                      </div>

                      {/* Official GCash Express Send Receiver Details Card */}
                      <div className="p-4 rounded-xl bg-[#0b1326] border border-blue-500/35 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-[11px] uppercase tracking-wider font-semibold text-blue-400">
                              GCash Express Send Receiver
                            </p>
                            <p className="text-sm font-semibold text-white mt-0.5">
                              {store.gcash_name || 'Karl Abalunan (KA•L A.)'}
                            </p>
                            <p className="font-mono text-base font-bold text-[#d4af37] mt-1 tabular-nums">
                              {store.gcash_number || '+63 912 396 3204'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const num = store.gcash_number || '+63 912 396 3204';
                              navigator.clipboard?.writeText(num.replace(/\s+/g, ''));
                              setCopiedGcashNumber(true);
                              setTimeout(() => setCopiedGcashNumber(false), 1800);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/35 border border-blue-400/40 text-xs font-semibold text-blue-200 inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                          >
                            {copiedGcashNumber ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy Number</span>
                              </>
                            )}
                          </button>
                        </div>

                        {store.gcash_qr_url && (
                          <div className="p-3 rounded-lg bg-white flex flex-col items-center justify-center gap-1.5">
                            <img
                              src={store.gcash_qr_url}
                              alt="GCash QR Code for Karl Abalunan"
                              className="max-h-48 w-auto object-contain rounded"
                            />
                            <span className="text-[11px] font-semibold text-zinc-800">
                              Scan QR in GCash App to Pay {formatPrice(bagSubtotal)}
                            </span>
                          </div>
                        )}

                        <p className="text-[11px] text-blue-200/80 leading-relaxed">
                          Note: Any masked or partial name on the receipt (<strong className="text-white font-mono">KA•L A.</strong>, <strong className="text-white font-mono">KAL•A.</strong>, <strong className="text-white font-mono">Karl</strong>, etc.) is accepted — AI strictly checks that the recipient number matches <strong className="text-white font-mono">{store.gcash_number || '+63 912 396 3204'}</strong> and the amount is <strong className="text-[#d4af37] font-mono">{formatPrice(bagSubtotal)}</strong>.
                        </p>
                      </div>

                      {store.payment_instructions && (
                        <div className="p-3.5 rounded-lg bg-[#161510] border border-[#d4af37]/30 space-y-1">
                          <p className="text-xs font-semibold text-[#d4af37]">Payment Instructions</p>
                          <p className="text-xs text-zinc-200 leading-relaxed whitespace-pre-line">
                            {store.payment_instructions}
                          </p>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                          Payment Method Used
                        </label>
                        <select
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value)}
                          className="w-full px-3.5 py-2.5 bg-[#09090b] border border-zinc-800 rounded-lg text-sm text-white outline-none focus:border-[#d4af37]/60"
                        >
                          {PAYMENT_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                          Upload Payment Receipt Screenshot
                        </label>
                        {receiptDataUrl ? (
                          <div className="rounded-lg border border-zinc-700 bg-[#09090b] overflow-hidden">
                            <div className="aspect-[16/10] bg-black flex items-center justify-center overflow-hidden">
                              <img
                                src={receiptDataUrl}
                                alt="Payment receipt preview"
                                className="max-h-full max-w-full object-contain"
                              />
                            </div>
                            <div className="px-3 py-2 border-t border-zinc-800 flex items-center justify-between gap-2 text-xs">
                              <span className="text-zinc-400 truncate font-mono">{receiptFileName}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setReceiptDataUrl(null);
                                  setReceiptFileName('');
                                }}
                                className="text-red-400 hover:text-red-300 shrink-0 cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        ) : (
                          <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-lg border border-dashed border-zinc-700 hover:border-[#d4af37]/60 bg-[#09090b] text-center cursor-pointer transition-colors">
                            <Upload className="w-5 h-5 text-[#d4af37]" />
                            <span className="text-xs font-medium text-zinc-200">
                              Click to upload receipt (PNG, JPG, WEBP)
                            </span>
                            <span className="text-[11px] text-zinc-500">
                              AI checks your exact amount ({formatPrice(bagSubtotal)}) · Auto-deleted at 12:00 AM daily
                            </span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              onChange={handleReceiptFileChange}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                          Order Notes (Optional)
                        </label>
                        <textarea
                          rows={2}
                          value={orderNotes}
                          onChange={(e) => setOrderNotes(e.target.value)}
                          placeholder="Any extra instructions for your delivery..."
                          className="w-full px-3.5 py-2 bg-[#09090b] border border-zinc-800 rounded-lg text-sm text-white placeholder:text-zinc-600 outline-none focus:border-[#d4af37]/60"
                        />
                      </div>
                    </form>
                  )}
                </>
              )}
            </div>

            {!confirmedOrder && bag.length > 0 && (
              <div className="p-6 border-t border-zinc-800 bg-[#0d0d10]">
                {checkoutStep === 'account' ? (
                  <button
                    type="submit"
                    form="store-account-form"
                    disabled={verifyingAccount}
                    className="w-full py-3 px-4 bg-[#d4af37] hover:bg-[#e0bd4c] disabled:opacity-50 text-zinc-950 text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {verifyingAccount ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Verifying CarX Account...</span>
                      </>
                    ) : (
                      <>
                        <span>Verify Account &amp; Continue</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="submit"
                    form="store-checkout-form"
                    disabled={submittingOrder || !receiptDataUrl}
                    className="w-full py-3 px-4 bg-[#d4af37] hover:bg-[#e0bd4c] disabled:opacity-50 text-zinc-950 text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {submittingOrder ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>AI Checking Receipt &amp; Syncing...</span>
                      </>
                    ) : (
                      <span>Submit Receipt &amp; Deliver ({formatPrice(bagSubtotal)})</span>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Silver & Gold Package Selector Modal */}
      {currencyModalTool && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setCurrencyModalTool(null)}
        >
          <div
            className="w-full max-w-lg bg-[#111114] border border-zinc-800 rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-5 border-b border-zinc-800 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-[#d4af37] font-mono mb-1 flex items-center gap-1.5">
                  <Coins className="w-3.5 h-3.5" />
                  <span>Silver &amp; Gold Packages</span>
                </p>
                <h3 className="font-serif text-xl font-semibold text-white">
                  Choose Your Package
                </h3>
                <p className="text-xs text-zinc-400 mt-1">
                  Select a Silver &amp; Gold bundle to add straight to your CarX Street cloud balance.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCurrencyModalTool(null)}
                className="w-9 h-9 rounded-lg border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
                aria-label="Close package selector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-2.5 max-h-[70vh] overflow-y-auto">
              {currencyPackages.map((pkg) => {
                const isSelected = selectedCurrencyPackage?.id === pkg.id;
                return (
                  <button
                    key={pkg.id}
                    type="button"
                    onClick={() => setSelectedPackageId(pkg.id)}
                    className={`w-full text-left px-4 py-3.5 rounded-xl border transition-colors flex items-center justify-between gap-4 cursor-pointer ${
                      isSelected
                        ? 'bg-[#d4af37]/10 border-[#d4af37] text-white'
                        : 'bg-[#09090b] border-zinc-800/90 text-zinc-200 hover:border-zinc-600'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          isSelected ? 'border-[#d4af37] bg-[#d4af37]' : 'border-zinc-600'
                        }`}
                      >
                        {isSelected && <Check className="w-2.5 h-2.5 text-zinc-950 stroke-[3]" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">
                          {formatPackageLabel(pkg)}
                        </p>
                        <p className="text-[11px] text-zinc-500 font-mono tabular-nums mt-0.5">
                          {pkg.silver.toLocaleString()} Silver · {pkg.gold.toLocaleString()} Gold
                        </p>
                      </div>
                    </div>
                    <span
                      className={`font-mono text-base font-bold tabular-nums shrink-0 ${
                        isSelected ? 'text-[#d4af37]' : 'text-white'
                      }`}
                    >
                      {formatPrice(pkg.price)}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="px-6 py-4 border-t border-zinc-800 bg-[#0d0d10] flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setCurrencyModalTool(null)}
                className="px-3.5 py-2.5 text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!selectedCurrencyPackage}
                onClick={() => handleConfirmCurrencyPackage(false)}
                className="px-4 py-2.5 border border-zinc-700 hover:border-zinc-500 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-200 hover:text-white text-xs font-medium rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add to Bag</span>
              </button>
              <button
                type="button"
                disabled={!selectedCurrencyPackage}
                onClick={() => handleConfirmCurrencyPackage(true)}
                className="px-5 py-2.5 bg-[#d4af37] hover:bg-[#e0bd4c] disabled:opacity-40 disabled:cursor-not-allowed text-zinc-950 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-2 cursor-pointer"
              >
                <span>
                  Buy Now{' '}
                  {selectedCurrencyPackage ? `(${formatPrice(selectedCurrencyPackage.price)})` : ''}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Profile Set Clone Account Setup Modal (Account-First Flow) */}
      {cloneModalPack && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setCloneModalPack(null)}
        >
          <div
            className="w-full max-w-lg bg-[#111114] border border-zinc-800 rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-5 border-b border-zinc-800 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs text-[#d4af37] font-mono mb-1 flex items-center gap-1.5">
                  <Car className="w-3.5 h-3.5" />
                  <span>Step 1 · Target CarX Account Setup</span>
                </p>
                <h3 className="font-serif text-xl font-semibold text-white truncate">
                  {cloneModalPack.display_name}
                </h3>
                <p className="text-xs text-zinc-400 mt-1">
                  Enter the CarX Street account where you want this {cloneModalPack.vehicle_count}-vehicle account delivered before proceeding to payment.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCloneModalPack(null)}
                className="w-9 h-9 rounded-lg border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                aria-label="Close account setup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              id="clone-setup-form"
              onSubmit={(e) => handleCloneSetupSubmit(e, true)}
              className="p-6 space-y-5 max-h-[75vh] overflow-y-auto"
            >
              {/* Buy This Account Info */}
              <div className="p-3.5 rounded-xl bg-[#d4af37]/10 border border-[#d4af37]/50 text-left">
                <p className="text-xs font-semibold text-white">Buy This Account</p>
                <p className="text-[11px] text-zinc-300 mt-1 leading-relaxed">
                  Deliver this complete account profile and all {cloneModalPack.vehicle_count} vehicles straight to your CarX Street account.
                </p>
              </div>

              {/* Existing vs Fresh CarX Account Toggle */}
              {selectedCloneMode === 'wipe_and_clone' && (
                <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-[#09090b] border border-zinc-800 text-xs">
                  <button
                    type="button"
                    onClick={() => setIsNewCarxAccount(false)}
                    className={`py-2 px-3 rounded-md font-medium transition-colors cursor-pointer ${
                      !isNewCarxAccount
                        ? 'bg-zinc-800 text-white font-semibold'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Existing CarX Account
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsNewCarxAccount(true)}
                    className={`py-2 px-3 rounded-md font-medium transition-colors cursor-pointer ${
                      isNewCarxAccount
                        ? 'bg-zinc-800 text-white font-semibold'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    New / Fresh Account
                  </button>
                </div>
              )}

              {accountError && (
                <div className="p-3 rounded-lg bg-red-950/30 border border-red-900/50 text-xs text-red-300">
                  {accountError}
                </div>
              )}

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Target CarX Street Email
                  </label>
                  <input
                    type="email"
                    required
                    value={carxEmail}
                    onChange={(e) => {
                      setCarxEmail(e.target.value);
                      setVerifiedAccount(null);
                      setAccountConfirmedForNewClone(false);
                    }}
                    placeholder="your-carx@email.com"
                    className="w-full px-3.5 py-2.5 bg-[#09090b] border border-zinc-800 rounded-lg text-sm text-white placeholder:text-zinc-600 outline-none focus:border-[#d4af37]/60"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Target CarX Street Password
                  </label>
                  <div className="relative">
                    <input
                      type={showCarxPassword ? 'text' : 'password'}
                      required
                      value={carxPassword}
                      onChange={(e) => {
                        setCarxPassword(e.target.value);
                        setVerifiedAccount(null);
                        setAccountConfirmedForNewClone(false);
                      }}
                      placeholder="Enter CarX account password"
                      className="w-full pl-3.5 pr-10 py-2.5 bg-[#09090b] border border-zinc-800 rounded-lg text-sm text-white placeholder:text-zinc-600 outline-none focus:border-[#d4af37]/60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCarxPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                      aria-label="Toggle password visibility"
                    >
                      {showCarxPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-500 mt-1">
                    {isNewCarxAccount
                      ? 'We will automatically register and clone this profile set onto this email & password once payment is verified.'
                      : 'We verify your CarX login first before you send payment. Your password is never stored.'}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Your Name
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full px-3.5 py-2.5 bg-[#09090b] border border-zinc-800 rounded-lg text-sm text-white placeholder:text-zinc-600 outline-none focus:border-[#d4af37]/60"
                  />
                </div>
              </div>
            </form>

            <div className="px-6 py-4 border-t border-zinc-800 bg-[#0d0d10] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <button
                type="button"
                disabled={verifyingAccount}
                onClick={(e) => handleCloneSetupSubmit(e, false)}
                className="px-3.5 py-2.5 text-xs font-medium text-zinc-300 hover:text-white border border-zinc-800 hover:border-zinc-600 rounded-lg transition-colors cursor-pointer"
              >
                Save Account &amp; Add More Services
              </button>
              <button
                type="submit"
                form="clone-setup-form"
                disabled={verifyingAccount}
                className="px-5 py-2.5 bg-[#d4af37] hover:bg-[#e0bd4c] disabled:opacity-50 text-zinc-950 text-xs font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {verifyingAccount ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Verifying CarX Account...</span>
                  </>
                ) : (
                  <>
                    <span>
                      {isNewCarxAccount ? 'Proceed to Payment' : 'Verify Account & Pay'} (
                      {formatPrice(cloneModalPack.price)})
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Car Injection Vehicle Selector Modal */}
      {carInjectorModalTool && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setCarInjectorModalTool(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[88vh] bg-[#111114] border border-zinc-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-4 sm:px-6 py-4 border-b border-zinc-800 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs text-[#d4af37] font-mono mb-1 flex items-center gap-1.5">
                  <Car className="w-3.5 h-3.5" />
                  <span>{carInjectorModalTool.name}</span>
                </p>
                <h3 className="font-serif text-lg sm:text-xl font-semibold text-white">
                  Choose Vehicles to Inject
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Select the specific vehicles you want added directly into your CarX Street garage.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCarInjectorModalTool(null)}
                className="w-9 h-9 rounded-lg border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                aria-label="Close vehicle selector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Collection Filter & Search Bar */}
            <div className="px-4 sm:px-6 py-3 border-b border-zinc-800/80 bg-[#0c0c0f] space-y-3">
              {injectableSources.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setInjectionSourceFilter('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      injectionSourceFilter === 'all'
                        ? 'bg-[#d4af37] text-zinc-950'
                        : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                    }`}
                  >
                    All Collections ({injectableCars.length})
                  </button>
                  {injectableSources.map((src) => (
                    <button
                      key={src.label}
                      type="button"
                      onClick={() => setInjectionSourceFilter(src.label)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        injectionSourceFilter === src.label
                          ? 'bg-[#d4af37] text-zinc-950'
                          : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                      }`}
                    >
                      {src.display_name} ({src.car_count})
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-[180px] sm:max-w-xs">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={injectionSearchQuery}
                    onChange={(e) => setInjectionSearchQuery(e.target.value)}
                    placeholder="Search car model or ID..."
                    className="w-full pl-9 pr-3 py-1.5 bg-[#09090b] border border-zinc-800 rounded-lg text-xs text-white placeholder:text-zinc-500 outline-none focus:border-[#d4af37]/60"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#09090b] border border-zinc-800 text-xs text-zinc-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={injectionMaxOut}
                      onChange={(e) => setInjectionMaxOut(e.target.checked)}
                      className="accent-[#d4af37] w-3.5 h-3.5 rounded cursor-pointer"
                    />
                    <span>Max Out Upgrades</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleSelectAllFilteredCars}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 cursor-pointer"
                  >
                    Select All Shown
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedInjectionUids([])}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Clear ({selectedInjectionUids.length})
                  </button>
                </div>
              </div>
            </div>

            {/* Vehicle Grid */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {loadingInjectableCars ? (
                <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
                  <Loader2 className="w-6 h-6 animate-spin text-[#d4af37]" />
                  <p className="text-xs">Loading curated vehicle catalog...</p>
                </div>
              ) : filteredInjectableCars.length === 0 ? (
                <div className="py-16 text-center text-sm text-zinc-500">
                  No vehicles match your search filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {filteredInjectableCars.map((car) => {
                    const isSelected = selectedInjectionUids.includes(car.uid);
                    const imgFailed = failedImages[`inj:${car.uid}`];
                    const isBanRisk = isFerrariF40BanRiskCar(car);
                    return (
                      <button
                        key={car.uid}
                        type="button"
                        onClick={() => toggleInjectionCarUid(car)}
                        className={`text-left rounded-xl border overflow-hidden flex flex-col transition-all cursor-pointer ${
                          isSelected
                            ? isBanRisk
                              ? 'bg-red-950/35 border-red-500 ring-1 ring-red-500/50'
                              : 'bg-[#d4af37]/10 border-[#d4af37] ring-1 ring-[#d4af37]/40'
                            : isBanRisk
                            ? 'bg-red-950/15 border-red-900/60 hover:border-red-500/70'
                            : 'bg-[#0b0b0e] border-zinc-800/80 hover:border-zinc-700'
                        }`}
                      >
                        <div className="aspect-[16/10] bg-zinc-950 relative flex items-center justify-center overflow-hidden">
                          {car.thumbnail && !imgFailed ? (
                            <img
                              src={car.thumbnail}
                              alt={car.name}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedImages((prev) => ({ ...prev, [`inj:${car.uid}`]: true }))
                              }
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="flex flex-col items-center justify-center text-zinc-700 gap-1">
                              <Car className="w-7 h-7 stroke-[1.5]" />
                              <span className="text-[10px] font-mono text-zinc-600">{car.descId}</span>
                            </div>
                          )}
                          {isBanRisk && (
                            <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-red-600/95 text-white text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 shadow">
                              <AlertCircle className="w-3 h-3 shrink-0" />
                              <span>Ban Risk</span>
                            </div>
                          )}
                          <div
                            className={`absolute top-2.5 right-2.5 w-6 h-6 rounded-full border flex items-center justify-center transition-colors ${
                              isSelected
                                ? isBanRisk
                                  ? 'bg-red-500 border-red-500 text-white'
                                  : 'bg-[#d4af37] border-[#d4af37] text-zinc-950'
                                : 'bg-black/70 border-zinc-600 text-transparent'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                        </div>
                        <div className="p-3.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-sm font-semibold text-white truncate">{car.name}</h4>
                            <span className="text-[10px] font-mono text-[#d4af37] shrink-0">
                              #{car.key}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-500 truncate">{car.source_name}</p>
                          {isBanRisk ? (
                            <p className="text-[11px] text-red-400 font-medium leading-snug">
                              Warning: Injecting ferrari40 carries a high ban risk.
                            </p>
                          ) : (
                            <p className="text-[11px] text-zinc-400 font-mono truncate">
                              Eng {car.specs.engine} · Body {car.specs.body} · Trans {car.specs.transmission}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Active Ban-Risk Guard Banner when Ferrari F40 (ferrarif40) is selected */}
            {selectedBanRiskCars.length > 0 && (
              <div className="px-4 sm:px-6 py-3.5 bg-red-950/60 border-t border-red-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-red-300">
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                    <span>High Ban Risk Guard — Ferrari F40 (ferrari40) Selected</span>
                  </div>
                  <p className="text-xs text-red-200/90 leading-relaxed">
                    Adding <strong>Ferrari F40 (ferrari40)</strong> to your account can trigger an anti-cheat ban in CarX Street 1.25.0. Remove it for safe delivery or confirm below that you accept the risk.
                  </p>
                  <label className="inline-flex items-center gap-2 pt-0.5 text-xs font-medium text-white cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={ferrariBanRiskAccepted}
                      onChange={(e) => setFerrariBanRiskAccepted(e.target.checked)}
                      className="accent-red-500 w-3.5 h-3.5 rounded cursor-pointer"
                    />
                    <span>I understand the ban risk of adding Ferrari F40 (ferrari40) and want to proceed anyway</span>
                  </label>
                </div>
                <button
                  type="button"
                  onClick={handleRemoveAllBanRiskCars}
                  className="px-3.5 py-2 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-400/50 text-xs font-semibold text-red-200 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
                >
                  Remove Ferrari F40 (Safe)
                </button>
              </div>
            )}

            {/* Footer */}
            <div className="px-4 sm:px-6 py-4 border-t border-zinc-800 bg-[#0d0d10] flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-zinc-300">
                Selected:{' '}
                <strong className="font-mono text-[#d4af37] tabular-nums">
                  {selectedInjectionUids.length}
                </strong>{' '}
                vehicle(s) ·{' '}
                <strong className="font-mono text-white tabular-nums">
                  {formatPrice(carInjectorModalTool.price)}
                </strong>
              </div>
              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setCarInjectorModalTool(null)}
                  className="px-3 py-2 text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    selectedInjectionUids.length === 0 ||
                    (selectedBanRiskCars.length > 0 && !ferrariBanRiskAccepted)
                  }
                  onClick={() => handleConfirmCarInjector(false)}
                  className="px-3.5 py-2 border border-zinc-700 hover:border-zinc-500 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-200 hover:text-white text-xs font-medium rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add to Bag ({selectedInjectionUids.length})</span>
                </button>
                <button
                  type="button"
                  disabled={
                    selectedInjectionUids.length === 0 ||
                    (selectedBanRiskCars.length > 0 && !ferrariBanRiskAccepted)
                  }
                  onClick={() => handleConfirmCarInjector(true)}
                  className="px-4 py-2 bg-[#d4af37] hover:bg-[#e0bd4c] disabled:opacity-40 disabled:cursor-not-allowed text-zinc-950 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>
                    Buy Now ({formatPrice(carInjectorModalTool.price)})
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Immediate Guard Confirmation Dialog when clicking Ferrari F40 (ferrari40) */}
            {pendingBanRiskCar && (
              <div
                className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
                onClick={() => setPendingBanRiskCar(null)}
              >
                <div
                  className="w-full max-w-md bg-[#131114] border border-red-500/60 rounded-2xl p-6 space-y-4 shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/40 flex items-center justify-center shrink-0">
                      <AlertCircle className="w-5 h-5 text-red-400" />
                    </div>
                    <div>
                      <p className="text-[11px] font-mono uppercase tracking-wider text-red-400 font-semibold">
                        Account Safety Guard
                      </p>
                      <h4 className="font-serif text-lg font-semibold text-white mt-0.5">
                        Ban Risk Warning: {pendingBanRiskCar.name}
                      </h4>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-300 leading-relaxed">
                    You selected <strong className="text-white">{pendingBanRiskCar.name}</strong> (
                    <span className="font-mono text-red-300">{pendingBanRiskCar.descId}</span>). Injecting{' '}
                    <span className="font-mono text-red-300">ferrari40</span> into a CarX Street 1.25.0 account carries a high risk of triggering an anti-cheat ban.
                  </p>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    We strongly recommend keeping this car unselected to protect your account. Do you still want to add it at your own risk?
                  </p>

                  <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={() => setPendingBanRiskCar(null)}
                      className="px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Keep Account Safe (Skip Car)
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmAddBanRiskCar}
                      className="px-4 py-2.5 rounded-lg bg-red-950/80 hover:bg-red-900/80 border border-red-500/60 text-red-200 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      I Accept the Ban Risk — Add Car
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Floating Messenger Help Button ( stays inside viewport and hides when a modal/drawer is open ) */}
      {!bagOpen && !inspectedPack && !cloneModalPack && !currencyModalTool && !carInjectorModalTool && (
        <a
          href={supportUrl}
          target="_blank"
          rel="noreferrer"
          aria-label="Need Help? Message on Messenger"
          className="fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-30 inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#111114]/95 hover:bg-[#18181d] border border-[#d4af37]/50 text-white text-xs font-semibold shadow-xl backdrop-blur-md transition-colors max-w-[calc(100vw-2rem)]"
        >
          <MessageCircle className="w-4 h-4 text-[#d4af37] shrink-0" />
          <span className="truncate">Help · Messenger</span>
        </a>
      )}
    </div>
  );
}
