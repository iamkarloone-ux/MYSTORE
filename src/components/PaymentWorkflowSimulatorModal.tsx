import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
  X,
  Play,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Loader2,
  Receipt,
  Sparkles,
  Send,
  Car,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';

export interface SimulatedReceiptOptions {
  amount: number;
  currencySymbol: string;
  paymentMethod: string;
  referenceNumber: string;
  customerName: string;
  storeName: string;
  scenario: 'valid' | 'underpaid' | 'wrong_number' | 'duplicate';
}

export function generateSampleReceiptDataUrl(opts: SimulatedReceiptOptions): string {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 820;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Background
  ctx.fillStyle = '#0c0e14';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header Banner
  const isGcash = opts.paymentMethod.toLowerCase().includes('gcash');
  ctx.fillStyle = isGcash ? '#0057e7' : '#141824';
  ctx.fillRect(0, 0, canvas.width, 150);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(isGcash ? 'GCash Express Send' : opts.paymentMethod, 44, 68);

  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = '16px sans-serif';
  ctx.fillText('OFFICIAL DIGITAL PAYMENT RECEIPT', 44, 102);

  // Card Container
  ctx.fillStyle = '#151821';
  ctx.strokeStyle = '#2a3042';
  ctx.lineWidth = 2;
  ctx.fillRect(36, 180, canvas.width - 72, 580);
  ctx.strokeRect(36, 180, canvas.width - 72, 580);

  // Status Pill
  ctx.fillStyle =
    opts.scenario === 'underpaid'
      ? '#f59e0b'
      : opts.scenario === 'wrong_number'
      ? '#f97316'
      : '#10b981';
  ctx.font = 'bold 16px monospace';
  ctx.fillText(
    opts.scenario === 'underpaid'
      ? '● PARTIAL TRANSFER COMPLETED'
      : opts.scenario === 'wrong_number'
      ? '● SENT TO DIFFERENT GCASH NUMBER'
      : '● PAYMENT SUCCESSFUL',
    68,
    230
  );

  // Sent To (GCash Express Send Receiver: Karl Abalunan / KA•L A. / +63 912 396 3204 vs Wrong Receiver)
  const recipientDisplay =
    opts.scenario === 'wrong_number' ? 'JU•N D.  (Other Account)' : 'KA•L A.  (Karl Abalunan)';
  const recipientNumberDisplay =
    opts.scenario === 'wrong_number' ? '+63 917 555 0199' : '+63 912 396 3204';

  ctx.fillStyle = '#9ca3af';
  ctx.font = '14px sans-serif';
  ctx.fillText('Express Send Recipient (Sent via GCash)', 68, 272);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(recipientDisplay, 68, 304);
  ctx.fillStyle = opts.scenario === 'wrong_number' ? '#f87171' : '#60a5fa';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(recipientNumberDisplay, 68, 330);

  // Amount Box
  ctx.fillStyle = '#0d0f16';
  ctx.fillRect(68, 348, canvas.width - 136, 118);
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(68, 348, canvas.width - 136, 118);

  ctx.fillStyle = '#9ca3af';
  ctx.font = '14px sans-serif';
  ctx.fillText('TOTAL AMOUNT SENT', 92, 384);

  ctx.fillStyle = '#d4af37';
  ctx.font = 'bold 44px monospace';
  const formattedAmt = `${opts.currencySymbol}${opts.amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
  ctx.fillText(formattedAmt, 92, 440);

  // Metadata Rows
  const rows: Array<[string, string]> = [
    [
      'Receiver No.',
      opts.scenario === 'wrong_number'
        ? '+63 917 555 0199 (JU•N D.)'
        : '+63 912 396 3204 (KA•L A.)',
    ],
    ['Sender Name', opts.customerName || 'Alex Rivera'],
    ['Ref No.', opts.referenceNumber],
    ['Timestamp', new Date().toLocaleString()],
    [
      'Verification Note',
      opts.scenario === 'valid'
        ? 'Exact Amount & Number Match'
        : opts.scenario === 'underpaid'
        ? 'Underpaid Transfer'
        : opts.scenario === 'wrong_number'
        ? 'Wrong Receiver Number'
        : 'Reused Reference Number',
    ],
  ];

  let y = 515;
  for (const [label, value] of rows) {
    ctx.fillStyle = '#9ca3af';
    ctx.font = '15px sans-serif';
    ctx.fillText(label, 68, y);

    ctx.fillStyle = '#f3f4f6';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(value, 260, y);

    ctx.strokeStyle = '#222634';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(68, y + 15);
    ctx.lineTo(canvas.width - 68, y + 15);
    ctx.stroke();

    y += 46;
  }

  ctx.fillStyle = '#6b7280';
  ctx.font = '13px monospace';
  ctx.fillText('Auto-purged daily at 12:00 AM · OpenRouter Vision Verified', 68, 792);

  return canvas.toDataURL('image/png');
}

interface SimulatorItem {
  type: 'profile_set' | 'tool';
  id: string;
  name: string;
  price: number;
  quantity: number;
  clone_mode?: 'wipe_and_clone' | 'inject_only';
  currency_package_id?: string;
  custom_silver?: number;
  custom_gold?: number;
}

interface SimulationStage {
  step: string;
  title: string;
  status: 'passed' | 'failed' | 'blocked';
  detail: string;
}

interface SimulationResponse {
  success: boolean;
  scenario: 'valid' | 'underpaid' | 'wrong_number' | 'duplicate';
  expected_total: number;
  simulated_sent_amount: number;
  stages: SimulationStage[];
  telegram_preview: string;
  order: {
    id: string;
    reference: string;
    customer_name: string;
    carx_email: string;
    payment_method: string;
    total: number;
    currency_symbol: string;
    status: string;
    ai_verification?: {
      status: string;
      detected_amount: number | null;
      detected_currency: string;
      reference_number: string;
      payment_provider: string;
      recipient_name?: string;
      recipient_number?: string;
      confidence: number;
      reason: string;
      model_used: string;
    };
    fulfillment?: {
      status: string;
      steps: Array<{ item: string; ok: boolean; message: string }>;
    };
  };
}

interface PaymentWorkflowSimulatorModalProps {
  open: boolean;
  onClose: () => void;
  currencySymbol: string;
  storeName: string;
  currentBagItems?: SimulatorItem[];
  onLoadSampleIntoCheckout?: (sample: {
    receiptDataUrl: string;
    receiptFileName: string;
    carxEmail: string;
    customerName: string;
    paymentMethod: string;
    presetItem?: SimulatorItem;
  }) => void;
  onOrderRecorded?: () => void;
}

const SAMPLE_PRESETS: Array<{
  key: string;
  label: string;
  subtitle: string;
  item: SimulatorItem;
}> = [
  {
    key: 'tier_50',
    label: '₱50 – 2.5M Silver & 2,900 Gold',
    subtitle: 'Silver & Gold Top-Up Package',
    item: {
      type: 'tool',
      id: 'currency_edit',
      name: 'Silver, Gold & XP Top-Up (2.5M Silver + 2.9K Gold)',
      price: 50,
      quantity: 1,
      currency_package_id: 'tier_50',
      custom_silver: 2_500_000,
      custom_gold: 2_900,
    },
  },
  {
    key: 'tier_160',
    label: '₱160 – 10M Silver & 10,000 Gold',
    subtitle: 'Max Tier Silver & Gold Package',
    item: {
      type: 'tool',
      id: 'currency_edit',
      name: 'Silver, Gold & XP Top-Up (10M Silver + 10K Gold)',
      price: 160,
      quantity: 1,
      currency_package_id: 'tier_160',
      custom_silver: 10_000_000,
      custom_gold: 10_000,
    },
  },
  {
    key: 'pack_01',
    label: 'Street Pack 01 — Buy This Account',
    subtitle: '45 Vehicles · Full Account Delivery',
    item: {
      type: 'profile_set',
      id: 'fb_firstsetsp1',
      name: 'Street Pack 01 — JDM & Euro Collection (Buy This Account)',
      price: 25,
      quantity: 1,
      clone_mode: 'wipe_and_clone',
    },
  },
  {
    key: 'max_xp_boost',
    label: 'Max Level XP Boost (93,000 XP)',
    subtitle: 'Driver Max Level 50 Service',
    item: {
      type: 'tool',
      id: 'max_xp_boost',
      name: 'Max Level XP Boost (93,000 XP)',
      price: 20,
      quantity: 1,
    },
  },
  {
    key: 'map_unlock',
    label: 'All Maps & Apartments Unlock',
    subtitle: 'Individual Cloud Service',
    item: {
      type: 'tool',
      id: 'map_unlocker',
      name: 'All Maps & Apartments Unlock',
      price: 8,
      quantity: 1,
    },
  },
];

export default function PaymentWorkflowSimulatorModal({
  open,
  onClose,
  currencySymbol,
  storeName,
  currentBagItems = [],
  onLoadSampleIntoCheckout,
  onOrderRecorded,
}: PaymentWorkflowSimulatorModalProps) {
  const [selectedPresetKey, setSelectedPresetKey] = useState<string>(
    currentBagItems.length > 0 ? 'current_bag' : 'tier_50'
  );
  const [scenario, setScenario] = useState<'valid' | 'underpaid' | 'wrong_number' | 'duplicate'>('valid');
  const [paymentMethod, setPaymentMethod] = useState('GCash / Local Transfer');
  const [carxEmail, setCarxEmail] = useState('demo.driver@carxstreet.test');
  const [customerName, setCustomerName] = useState('Alex Rivera');
  const [runLiveAi, setRunLiveAi] = useState(false);
  const [recordTestOrder, setRecordTestOrder] = useState(false);

  const [running, setRunning] = useState(false);
  const [activeStageIndex, setActiveStageIndex] = useState<number>(-1);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string>('');
  const [result, setResult] = useState<SimulationResponse | null>(null);
  const [simError, setSimError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedPresetKey(currentBagItems.length > 0 ? 'current_bag' : 'tier_50');
    }
  }, [open, currentBagItems.length]);

  const activeItems: SimulatorItem[] = useMemo(() => {
    if (selectedPresetKey === 'current_bag' && currentBagItems.length > 0) {
      return currentBagItems;
    }
    const found = SAMPLE_PRESETS.find((p) => p.key === selectedPresetKey) || SAMPLE_PRESETS[0];
    return [found.item];
  }, [selectedPresetKey, currentBagItems]);

  const expectedTotal = useMemo(
    () => Math.round(activeItems.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) / 100,
    [activeItems]
  );

  const simulatedAmount = useMemo(
    () => (scenario === 'underpaid' ? Math.max(1, Math.round(expectedTotal * 0.4 * 100) / 100) : expectedTotal),
    [scenario, expectedTotal]
  );

  useEffect(() => {
    if (!open) return;
    const refNo =
      scenario === 'duplicate'
        ? 'GC-9081726354'
        : `GC-${Math.floor(1000000000 + Math.random() * 9000000000)}`;
    const url = generateSampleReceiptDataUrl({
      amount: simulatedAmount,
      currencySymbol: currencySymbol || '₱',
      paymentMethod,
      referenceNumber: refNo,
      customerName,
      storeName,
      scenario,
    });
    setReceiptPreviewUrl(url);
  }, [open, simulatedAmount, currencySymbol, paymentMethod, customerName, storeName, scenario]);

  if (!open) return null;

  const handleRunSimulation = async () => {
    setRunning(true);
    setSimError(null);
    setResult(null);
    setActiveStageIndex(0);

    const refNo =
      scenario === 'duplicate'
        ? 'GC-9081726354'
        : `GC-${Math.floor(1000000000 + Math.random() * 9000000000)}`;
    const freshReceiptUrl = generateSampleReceiptDataUrl({
      amount: simulatedAmount,
      currencySymbol: currencySymbol || '₱',
      paymentMethod,
      referenceNumber: refNo,
      customerName,
      storeName,
      scenario,
    });
    setReceiptPreviewUrl(freshReceiptUrl);

    try {
      const res = await axios.post('/api/store/simulate-workflow', {
        scenario,
        customer_name: customerName,
        carx_email: carxEmail,
        payment_method: paymentMethod,
        items: activeItems,
        run_live_ai: runLiveAi,
        record_test_order: recordTestOrder,
        receipt_image: freshReceiptUrl,
      });

      const data: SimulationResponse = res.data;
      // Animate stages sequentially for visual clarity
      for (let i = 0; i < (data.stages?.length || 5); i++) {
        setActiveStageIndex(i);
        await new Promise((r) => setTimeout(r, 220));
      }
      setResult(data);
      if (recordTestOrder && onOrderRecorded) {
        onOrderRecorded();
      }
    } catch (err: any) {
      setSimError(err?.response?.data?.error || 'Could not complete workflow simulation.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] bg-[#111114] border border-zinc-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between gap-4 bg-[#0d0d10]">
          <div>
            <p className="text-xs font-mono text-[#d4af37] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Interactive Sandbox · End-to-End Payment &amp; Auto-Delivery</span>
            </p>
            <h3 className="font-serif text-xl font-semibold text-white mt-0.5">
              Payment Workflow Simulator
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
            aria-label="Close payment simulator"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Controls & Generated Receipt Preview */}
          <div className="lg:col-span-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                1. Choose Item / Package to Simulate
              </label>
              <div className="space-y-1.5">
                {currentBagItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedPresetKey('current_bag')}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                      selectedPresetKey === 'current_bag'
                        ? 'bg-[#d4af37]/15 border-[#d4af37] text-white'
                        : 'bg-[#09090b] border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-semibold truncate">
                        Current Order Bag ({currentBagItems.length} item{currentBagItems.length > 1 ? 's' : ''})
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {currentBagItems.map((i) => i.name).join(', ')}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-[#d4af37] shrink-0">
                      {currencySymbol}
                      {currentBagItems.reduce((s, i) => s + i.price * i.quantity, 0)}
                    </span>
                  </button>
                )}

                {SAMPLE_PRESETS.map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => setSelectedPresetKey(preset.key)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                      selectedPresetKey === preset.key
                        ? 'bg-[#d4af37]/15 border-[#d4af37] text-white'
                        : 'bg-[#09090b] border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{preset.label}</p>
                      <p className="text-[11px] text-zinc-500 truncate">{preset.subtitle}</p>
                    </div>
                    <span className="font-mono font-bold text-[#d4af37] shrink-0">
                      {currencySymbol}
                      {preset.item.price}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                2. Select Payment Receipt Scenario
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setScenario('valid')}
                  className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    scenario === 'valid'
                      ? 'bg-emerald-950/40 border-emerald-500/70 text-emerald-300'
                      : 'bg-[#09090b] border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  <p className="text-xs font-semibold">Exact Match</p>
                  <p className="text-[10px] opacity-80 mt-0.5">
                    {currencySymbol}
                    {expectedTotal} to +63 912 396 3204 · Validated
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setScenario('underpaid')}
                  className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    scenario === 'underpaid'
                      ? 'bg-amber-950/40 border-amber-500/70 text-amber-300'
                      : 'bg-[#09090b] border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  <p className="text-xs font-semibold">Underpaid</p>
                  <p className="text-[10px] opacity-80 mt-0.5">
                    {currencySymbol}
                    {Math.max(1, Math.round(expectedTotal * 0.4))} instead of {currencySymbol}
                    {expectedTotal} · Rejected
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setScenario('wrong_number')}
                  className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    scenario === 'wrong_number'
                      ? 'bg-orange-950/40 border-orange-500/70 text-orange-300'
                      : 'bg-[#09090b] border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  <p className="text-xs font-semibold">Wrong Number</p>
                  <p className="text-[10px] opacity-80 mt-0.5">
                    Sent to +63 917 555 0199 · Rejected
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setScenario('duplicate')}
                  className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    scenario === 'duplicate'
                      ? 'bg-red-950/40 border-red-500/70 text-red-300'
                      : 'bg-[#09090b] border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  <p className="text-xs font-semibold">Duplicate Ref</p>
                  <p className="text-[10px] opacity-80 mt-0.5">
                    Reused Ref No. · Anti-Replay Block
                  </p>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                  Target CarX Email
                </label>
                <input
                  type="email"
                  value={carxEmail}
                  onChange={(e) => setCarxEmail(e.target.value)}
                  className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-lg text-xs text-white font-mono outline-none focus:border-[#d4af37]/60"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                  Payment Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/60"
                >
                  <option value="GCash / Local Transfer">GCash / Local Transfer</option>
                  <option value="PayPal">PayPal</option>
                  <option value="Crypto (USDT)">Crypto (USDT)</option>
                  <option value="Bank / Wise Transfer">Bank / Wise Transfer</option>
                </select>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={runLiveAi}
                  onChange={(e) => setRunLiveAi(e.target.checked)}
                  className="rounded border-zinc-700 bg-zinc-900 text-[#d4af37] focus:ring-0"
                />
                <span>Use live OpenRouter Vision API on synthetic receipt (if key configured)</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={recordTestOrder}
                  onChange={(e) => setRecordTestOrder(e.target.checked)}
                  className="rounded border-zinc-700 bg-zinc-900 text-[#d4af37] focus:ring-0"
                />
                <span>Save simulated order &amp; receipt in Admin Client Orders</span>
              </label>
            </div>

            {/* Synthetic Receipt Thumbnail Preview */}
            {receiptPreviewUrl && (
              <div className="p-3 rounded-xl bg-[#09090b] border border-zinc-800/90 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400 font-medium inline-flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5 text-[#d4af37]" />
                    Generated Test Receipt Screenshot
                  </span>
                  <span className="font-mono text-[11px] text-[#d4af37]">
                    {currencySymbol}
                    {simulatedAmount}
                  </span>
                </div>
                <div className="aspect-[16/10] bg-black rounded-lg overflow-hidden flex items-center justify-center border border-zinc-800">
                  <img
                    src={receiptPreviewUrl}
                    alt="Simulated payment receipt"
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Live 5-Stage Workflow Execution & Results */}
          <div className="lg:col-span-7 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  5-Stage Automated Pipeline Trace
                </h4>
                <span className="text-xs font-mono text-zinc-500">
                  Expected Total: {currencySymbol}
                  {expectedTotal}
                </span>
              </div>

              {simError && (
                <div className="p-3 rounded-xl bg-red-950/30 border border-red-900/50 text-xs text-red-300">
                  {simError}
                </div>
              )}

              {/* 5 Pipeline Stages */}
              <div className="space-y-2.5">
                {(
                  result?.stages || [
                    {
                      step: '01',
                      title: 'Step 1 · Target CarX Account Pre-Check',
                      status: 'passed',
                      detail: `Verifies ${carxEmail} session before payment is sent.`,
                    },
                    {
                      step: '02',
                      title: 'Step 2 · Receipt Upload & SHA-256 Anti-Replay Guard',
                      status: scenario === 'duplicate' ? 'failed' : 'passed',
                      detail: 'Decodes screenshot & checks SHA-256 hash against today’s receipt ledger.',
                    },
                    {
                      step: '03',
                      title: 'Step 3 · OpenRouter Vision AI Amount, Receiver Number & Ref Check',
                      status: scenario === 'valid' ? 'passed' : 'failed',
                      detail:
                        scenario === 'wrong_number'
                          ? `Detects recipient number mismatch (+63 917 555 0199 instead of +63 912 396 3204 / KA•L A.) and rejects receipt.`
                          : `Compares receipt transfer (${currencySymbol}${simulatedAmount} to +63 912 396 3204) against exact order total (${currencySymbol}${expectedTotal}).`,
                    },
                    {
                      step: '04',
                      title: 'Step 4 · Telegram Photo Forward & 12:00 AM Purge Queue',
                      status: 'passed',
                      detail: 'Forwards receipt photo to Telegram admin & schedules midnight auto-deletion.',
                    },
                    {
                      step: '05',
                      title: 'Step 5 · Automated CarX 1.25.0 Cloud Delivery',
                      status: scenario === 'valid' ? 'passed' : 'blocked',
                      detail:
                        scenario === 'valid'
                          ? 'Automatically clones profile set / injects Silver & Gold straight to CarX cloud.'
                          : 'Blocks automatic delivery when AI receipt check fails.',
                    },
                  ]
                ).map((stg, idx) => {
                  const isCompleted = result !== null || idx <= activeStageIndex;
                  const isCurrent = running && idx === activeStageIndex;
                  return (
                    <div
                      key={stg.step}
                      className={`p-3.5 rounded-xl border transition-all ${
                        !isCompleted
                          ? 'bg-[#09090b]/60 border-zinc-800/60 opacity-60'
                          : stg.status === 'passed'
                          ? 'bg-emerald-950/20 border-emerald-800/50'
                          : 'bg-amber-950/20 border-amber-800/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <span className="font-mono text-xs text-[#d4af37] font-bold mt-0.5">
                            {stg.step}
                          </span>
                          <div>
                            <p className="text-xs font-semibold text-white">{stg.title}</p>
                            <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                              {stg.detail}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0">
                          {isCurrent ? (
                            <Loader2 className="w-4 h-4 animate-spin text-[#d4af37]" />
                          ) : !result ? (
                            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-zinc-800 text-zinc-400">
                              Ready
                            </span>
                          ) : stg.status === 'passed' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              PASSED
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-amber-400">
                              <AlertCircle className="w-3.5 h-3.5" />
                              {stg.status.toUpperCase()}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Detailed Simulation Verdict Output */}
              {result && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                  {/* AI Receipt Verdict */}
                  <div className="p-3.5 rounded-xl bg-[#09090b] border border-zinc-800 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-zinc-200 inline-flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#d4af37]" />
                        AI Receipt Verdict
                      </span>
                      <span
                        className={`font-mono text-[11px] font-bold uppercase ${
                          result.order.ai_verification?.status === 'validated'
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {result.order.ai_verification?.status} (
                        {result.order.ai_verification?.confidence}%)
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-zinc-400">
                      Detected: {result.order.ai_verification?.detected_currency}
                      {result.order.ai_verification?.detected_amount} · Ref:{' '}
                      {result.order.ai_verification?.reference_number}
                    </p>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      {result.order.ai_verification?.reason}
                    </p>
                  </div>

                  {/* CarX Account Delivery Steps */}
                  <div className="p-3.5 rounded-xl bg-[#09090b] border border-zinc-800 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-zinc-200 inline-flex items-center gap-1.5">
                        <Car className="w-3.5 h-3.5 text-[#d4af37]" />
                        CarX Cloud Delivery Log
                      </span>
                      <span className="font-mono text-[11px] text-zinc-400 uppercase">
                        {result.order.fulfillment?.status}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {result.order.fulfillment?.steps.map((st, i) => (
                        <p
                          key={i}
                          className={`text-[11px] leading-relaxed ${
                            st.ok ? 'text-emerald-400/90' : 'text-amber-400/90'
                          }`}
                        >
                          {st.ok ? '✓' : '⚠'} <strong>{st.item}:</strong> {st.message}
                        </p>
                      ))}
                    </div>
                  </div>

                  {/* Telegram Notification Preview */}
                  <div className="md:col-span-2 p-3.5 rounded-xl bg-[#09090b] border border-zinc-800 space-y-1.5">
                    <p className="text-xs font-semibold text-zinc-300 inline-flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5 text-[#d4af37]" />
                      Telegram Admin Alert &amp; 12:00 AM Purge Caption Preview
                    </p>
                    <pre className="text-[11px] font-mono text-zinc-400 whitespace-pre-wrap leading-relaxed bg-black/50 p-2.5 rounded-lg border border-zinc-800/80">
                      {result.telegram_preview}
                    </pre>
                  </div>
                </div>
              )}
            </div>

            {/* Action Footer */}
            <div className="pt-4 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-3">
              {onLoadSampleIntoCheckout ? (
                <button
                  type="button"
                  onClick={() => {
                    const preset =
                      SAMPLE_PRESETS.find((p) => p.key === selectedPresetKey) || SAMPLE_PRESETS[0];
                    onLoadSampleIntoCheckout({
                      receiptDataUrl: receiptPreviewUrl,
                      receiptFileName: `sample-receipt-${scenario}-${simulatedAmount}.png`,
                      carxEmail,
                      customerName,
                      paymentMethod,
                      presetItem:
                        selectedPresetKey === 'current_bag' ? undefined : preset.item,
                    });
                    onClose();
                  }}
                  className="px-3.5 py-2.5 rounded-lg border border-zinc-700 hover:border-[#d4af37] text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <span>Load Sample Receipt into Live Checkout</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#d4af37]" />
                </button>
              ) : (
                <div />
              )}

              <button
                type="button"
                disabled={running}
                onClick={handleRunSimulation}
                className="px-5 py-2.5 rounded-lg bg-[#d4af37] hover:bg-[#e0bd4c] disabled:opacity-50 text-zinc-950 text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                {running ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Simulating Pipeline...</span>
                  </>
                ) : result ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Re-Run Simulation</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Run Payment Workflow Simulation</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
