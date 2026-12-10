import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import { 
  Users, 
  Files, 
  Palette, 
  History, 
  Plus, 
  Trash2, 
  RefreshCw,
  Search,
  LogOut,
  ShieldCheck,
  X,
  FileText,
  AlertCircle,
  HelpCircle,
  CheckCircle2,
  Menu,
  Upload,
  Car,
  Image as ImageIcon,
  Save,
  Check,
  Grid,
  Table,
  Layers,
  Loader2,
  ExternalLink,
  Coins,
  Server,
  KeyRound,
  RotateCcw,
  Archive,
  Download,
  Store
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import CurrencyPresetManager from '../components/CurrencyPresetManager';
import ToolAdministrationManager from '../components/ToolAdministrationManager';
import StoreControlManager from '../components/StoreControlManager';


// Helper function to parse cosmetic keys from JSON, CarX profile objects, or raw text lists
const COSMETIC_STRUCTURAL_KEYS = new Set([
  'keys', 'values', 'seed', 'items', 'external', 'cosmetic_keys', 'entitlements',
  'cosmetic_valid', 'battle_pass_event_rewards', 'profile_customization_set',
  'resources', 'profile', 'cars', 'save_revision', 'data_version', 'nickname',
  'avatar', 'banner', 'frame'
]);

const inferCosmeticCategory = (key: string, fallbackCategory: string) => {
  const lowerKey = key.toLowerCase();
  if (lowerKey.includes('banner')) return 'banner';
  if (lowerKey.includes('avatar')) return 'avatar';
  if (lowerKey.includes('frame')) return 'frame';
  if (lowerKey.includes('plate')) return 'plate';
  if (lowerKey.includes('emoji')) return 'emoji';
  if (lowerKey.includes('rim')) return 'rim';
  return fallbackCategory;
};

const parseCosmeticsSource = (text: string, defaultCategory: string) => {
  const extractedMap = new Map<string, { key: string; category?: string; name?: string; is_active?: boolean }>();

  const addCandidate = (rawKey: any, explicitCat?: string, explicitName?: string, explicitActive?: boolean) => {
    const key = String(rawKey || '').trim();
    if (!key || key.length < 3) return;
    if (COSMETIC_STRUCTURAL_KEYS.has(key.toLowerCase())) return;
    if (!extractedMap.has(key)) {
      extractedMap.set(key, { key, category: explicitCat, name: explicitName, is_active: explicitActive });
    }
  };

  try {
    const parsed = JSON.parse(text);
    const walk = (node: any) => {
      if (!node) return;
      if (Array.isArray(node)) {
        for (const item of node) {
          if (typeof item === 'string') {
            addCandidate(item);
          } else if (item && typeof item === 'object') {
            if (typeof item.key === 'string') {
              addCandidate(item.key, item.category, item.name, item.is_active);
            } else if (typeof item.id === 'string') {
              addCandidate(item.id, item.category, item.name, item.is_active);
            }
          }
        }
        return;
      }
      if (typeof node === 'object') {
        if (node.battle_pass_event_rewards && Array.isArray(node.battle_pass_event_rewards.keys)) {
          walk(node.battle_pass_event_rewards.keys);
        }
        if (node.profile_customization_set && typeof node.profile_customization_set === 'object') {
          for (const k of Object.keys(node.profile_customization_set)) {
            addCandidate(k);
          }
        }
        for (const [prop, val] of Object.entries(node)) {
          if (prop === 'battle_pass_event_rewards' || prop === 'profile_customization_set') continue;
          if (Array.isArray(val) && ['keys', 'cosmetic_keys', 'entitlements', 'cosmetic_valid', 'items', 'rewards', 'cosmetics'].includes(prop)) {
            walk(val);
          } else if (typeof val === 'string' && !COSMETIC_STRUCTURAL_KEYS.has(prop.toLowerCase())) {
            addCandidate(val);
          } else if (val && typeof val === 'object' && !Array.isArray(val) && Object.keys(val).length === 0) {
            // Map like { "avatar_1": {}, "banner_2": {} }
            addCandidate(prop);
          } else if (Array.isArray(val)) {
            walk(val);
          }
        }
      }
    };
    walk(parsed);
  } catch (_) {
    // Will fall back to regex parser below
  }

  if (extractedMap.size === 0) {
    const regex = /"([^"]+)"|'([^']+)'|([a-zA-Z0-9_-]+)/g;
    let match;
    while ((match = regex.exec(text)) !== null) {
      const candidate = match[1] || match[2] || match[3];
      if (candidate && candidate.length > 3 && (candidate.includes('_') || candidate.startsWith('unlock'))) {
        addCandidate(candidate);
      }
    }
  }

  return Array.from(extractedMap.values()).map(({ key, category: explicitCat, name: explicitName, is_active }) => {
    const normalizedExplicit = explicitCat ? explicitCat.trim().toLowerCase() : '';
    const category = ['banner', 'avatar', 'frame', 'plate', 'emoji', 'rim'].includes(normalizedExplicit)
      ? normalizedExplicit
      : inferCosmeticCategory(key, defaultCategory);

    const name = (explicitName && explicitName.trim()) || key
      .replace(/^unlock_/, '')
      .replace(/_/g, ' ')
      .replace(/\b\w/g, c => c.toUpperCase());

    return { key, category, name, is_active: is_active !== false };
  });
};

export default function AdminDashboard() {
  const { logout } = useAuth();
  const { success: showSuccess, error: showError, info: showInfo, warn: showWarning } = useNotification();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'store' | 'users' | 'sets' | 'base-accounts' | 'tool-admin' | 'cosmetics' | 'vehicles' | 'presets' | 'logs'>('store');
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [filterText, setFilterText] = useState('');

  // Modal controls
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [cosmeticsTab, setCosmeticsTab] = useState<'single' | 'bulk'>('single');
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Base Accounts State
  const [baseLabel, setBaseLabel] = useState('');
  const [baseEmail, setBaseEmail] = useState('');
  const [basePassword, setBasePassword] = useState('');
  const [baseDesc, setBaseDesc] = useState('');
  const [basePrice, setBasePrice] = useState<string>('150');
  const [baseCoverUrl, setBaseCoverUrl] = useState('');
  const [baseGalleryUrls, setBaseGalleryUrls] = useState<string[]>([]);
  const [testingBaseId, setTestingBaseId] = useState<string | null>(null);
  const [uploadingBaseCoverId, setUploadingBaseCoverId] = useState<string | null>(null);

  // Custom Delete Confirmation State
  const [deleteTargetItem, setDeleteTargetItem] = useState<any | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Single Cosmetic State
  const [singleKey, setSingleKey] = useState('');
  const [singleName, setSingleName] = useState('');
  const [singleCategory, setSingleCategory] = useState('avatar');

  // Bulk Cosmetic State
  const [bulkText, setBulkText] = useState('');
  const [defaultCategory, setDefaultCategory] = useState('avatar');
  const [cosmeticCategoryFilter, setCosmeticCategoryFilter] = useState<string>('all');

  // User creation state
  const [userEmail, setUserEmail] = useState('');
  const [userPassword, setUserPassword] = useState('');
  const [userTelegram, setUserTelegram] = useState('');

  // Set creation & download state
  const [setLabel, setSetLabel] = useState('');
  const [setDesc, setSetDesc] = useState('');
  const [setJsonText, setSetJsonText] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [downloadingSetId, setDownloadingSetId] = useState<string | null>(null);

  // Vehicle Metadata State
  const [vDescId, setVDescId] = useState('');
  const [vThumbUrl, setVThumbUrl] = useState('');

  // Source Profile & Vehicle Synchronization State
  const [allSets, setAllSets] = useState<any[]>([]);
  const [selectedVaultLabel, setSelectedVaultLabel] = useState<string>('');
  const [sourceVaultCars, setSourceVaultCars] = useState<any[]>([]);
  const [loadingVaultCars, setLoadingVaultCars] = useState(false);
  const [vehicleViewMode, setVehicleViewMode] = useState<'vault' | 'table'>('vault');
  const [thumbnailDrafts, setThumbnailDrafts] = useState<Record<string, string>>({});
  const [savingThumbnailSeed, setSavingThumbnailSeed] = useState<string | null>(null);
  const [uploadingSeedKey, setUploadingSeedKey] = useState<string | null>(null);
  const [uploadingModalFile, setUploadingModalFile] = useState<boolean>(false);

  // Direct Supabase Storage 'images' upload helper
  const handleFileUploadToSupabase = async (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const base64Data = reader.result as string;
          const res = await axios.post('/api/admin/upload-image', {
            fileName: file.name,
            fileData: base64Data,
            mimeType: file.type
          });
          if (res.data?.url) {
            resolve(res.data.url);
          } else {
            reject(new Error("No public URL returned from Supabase Storage"));
          }
        } catch (err: any) {
          reject(err);
        }
      };
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(file);
    });
  };

  const handleCarCardFileUpload = async (seedKey: string, carName: string, file: File, descId?: string, carId?: string) => {
    if (!file) return;
    setUploadingSeedKey(seedKey);
    try {
      const publicUrl = await handleFileUploadToSupabase(file);
      setThumbnailDrafts(prev => ({ ...prev, [seedKey]: publicUrl }));

      const keysToBind = Array.from(
        new Set(
          [
            selectedVaultLabel ? `${selectedVaultLabel}:${seedKey}` : '',
            descId || '',
            seedKey,
            carId || ''
          ].filter(Boolean)
        )
      );

      for (const bindKey of keysToBind) {
        await axios.post('/api/admin/vehicles', {
          desc_id: bindKey,
          thumbnail_url: publicUrl
        });
      }

      showSuccess(`Image uploaded to Supabase 'images' bucket & bound to ${carName}!`, "Upload Successful");
      setSourceVaultCars(prev => (Array.isArray(prev) ? prev : []).map(c => c.key === seedKey ? { ...c, thumbnail: publicUrl } : c));
      fetchData();
    } catch (err: any) {
      showError(err.response?.data?.error || err.message || "Failed to upload image", "Upload Error");
    } finally {
      setUploadingSeedKey(null);
    }
  };

  const handleModalFileUpload = async (file: File) => {
    if (!file) return;
    setUploadingModalFile(true);
    try {
      const publicUrl = await handleFileUploadToSupabase(file);
      if (activeTab === 'base-accounts') {
        setBaseCoverUrl((prev) => prev || publicUrl);
        setBaseGalleryUrls((prev) => Array.from(new Set([...prev, publicUrl])));
      } else {
        setVThumbUrl(publicUrl);
      }
      showSuccess("Image uploaded successfully!", "Upload Successful");
    } catch (err: any) {
      showError(err.response?.data?.error || err.message || "Failed to upload image", "Upload Error");
    } finally {
      setUploadingModalFile(false);
    }
  };

  const handleBaseModalGalleryUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingModalFile(true);
    try {
      const fileArray = Array.from(files);
      const uploadedUrls: string[] = [];
      for (const file of fileArray) {
        const publicUrl = await handleFileUploadToSupabase(file);
        uploadedUrls.push(publicUrl);
      }
      if (uploadedUrls.length > 0) {
        setBaseCoverUrl((prev) => prev || uploadedUrls[0]);
        setBaseGalleryUrls((prev) => Array.from(new Set([...prev, ...uploadedUrls])));
        showSuccess(
          `Uploaded ${uploadedUrls.length} inventory screenshot${uploadedUrls.length > 1 ? 's' : ''}!`,
          "Inventory Photos Uploaded"
        );
      }
    } catch (err: any) {
      showError(err.response?.data?.error || err.message || "Failed to upload inventory photos", "Upload Error");
    } finally {
      setUploadingModalFile(false);
    }
  };

  const handleBaseAccountRowCoverUpload = async (baseAcc: any, files: FileList | null) => {
    if (!files || files.length === 0 || !baseAcc?.id) return;
    setUploadingBaseCoverId(baseAcc.id);
    try {
      const fileArray = Array.from(files);
      const uploadedUrls: string[] = [];
      for (const file of fileArray) {
        const publicUrl = await handleFileUploadToSupabase(file);
        uploadedUrls.push(publicUrl);
      }
      if (uploadedUrls.length === 0) return;

      const existingGallery: string[] = Array.isArray(baseAcc.gallery_images)
        ? baseAcc.gallery_images
        : baseAcc.cover_image
        ? [baseAcc.cover_image]
        : [];
      const mergedGallery = Array.from(new Set([...existingGallery, ...uploadedUrls]));
      const nextCover = baseAcc.cover_image || uploadedUrls[0];

      await axios.put(`/api/admin/base-accounts/${baseAcc.id}`, {
        cover_image: nextCover,
        gallery_images: mergedGallery,
      });
      setData((prev) =>
        (Array.isArray(prev) ? prev : []).map((row) =>
          row.id === baseAcc.id
            ? { ...row, cover_image: nextCover, gallery_images: mergedGallery }
            : row
        )
      );
      showSuccess(
        `Uploaded ${uploadedUrls.length} inventory photo${uploadedUrls.length > 1 ? 's' : ''} for "${baseAcc.label}".`,
        "Inventory Photos Saved"
      );
    } catch (err: any) {
      showError(err.response?.data?.error || err.message || "Failed to upload inventory photos", "Upload Error");
    } finally {
      setUploadingBaseCoverId(null);
    }
  };

  // Fetch available base accounts & profile sets for Vehicle Images vault selector
  const fetchProfileSets = async () => {
    try {
      const [baseRes, setsRes] = await Promise.all([
        axios.get('/api/admin/base-accounts').catch(() => ({ data: [] })),
        axios.get('/api/admin/profile-sets').catch(() => ({ data: [] })),
      ]);
      const baseList = (Array.isArray(baseRes.data) ? baseRes.data : []).map((b: any) => ({
        id: b.id,
        label: b.label,
        description: `Base Account (${b.email})`,
      }));
      const setsList = Array.isArray(setsRes.data) ? setsRes.data : [];
      const combined = [...baseList, ...setsList];
      setAllSets(combined);
      if (combined.length > 0 && !selectedVaultLabel) {
        setSelectedVaultLabel(combined[0].label);
      }
    } catch (err) {
      console.error('Failed to load source accounts/sets:', err);
    }
  };

  // Fetch cars for chosen profile set
  const fetchSourceVaultCars = async (label: string) => {
    if (!label) return;
    setLoadingVaultCars(true);
    try {
      const res = await axios.get(`/api/reseller/profile-sets/${encodeURIComponent(label)}/cars`);
      const carsList = Array.isArray(res.data) ? res.data : (res.data?.cars || []);
      setSourceVaultCars(carsList);
      const initialDrafts: Record<string, string> = {};
      carsList.forEach((c: any) => {
        initialDrafts[c.key] = c.thumbnail || '';
      });
      setThumbnailDrafts(initialDrafts);
    } catch (err) {
      console.error('Failed to load cars from profile set:', err);
      setSourceVaultCars([]);
      showError("Failed to parse cars from selected profile set.", "Vault Read Error");
    } finally {
      setLoadingVaultCars(false);
    }
  };

  useEffect(() => {
    fetchData();
    if (activeTab === 'vehicles' || activeTab === 'sets') {
      fetchProfileSets();
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'vehicles' && selectedVaultLabel) {
      fetchSourceVaultCars(selectedVaultLabel);
    }
  }, [selectedVaultLabel, activeTab]);

  const handleSaveCarThumbnail = async (seedKey: string, carName: string, descId?: string, carId?: string) => {
    const url = (thumbnailDrafts[seedKey] || '').trim();
    setSavingThumbnailSeed(seedKey);
    try {
      const keysToBind = Array.from(
        new Set(
          [
            selectedVaultLabel ? `${selectedVaultLabel}:${seedKey}` : '',
            descId || '',
            seedKey,
            carId || ''
          ].filter(Boolean)
        )
      );

      for (const bindKey of keysToBind) {
        await axios.post('/api/admin/vehicles', {
          desc_id: bindKey,
          thumbnail_url: url
        });
      }

      showSuccess(`Thumbnail assigned to ${carName} (ID #${carId || seedKey})`, "Thumbnail Saved");
      setSourceVaultCars(prev => (Array.isArray(prev) ? prev : []).map(c => c.key === seedKey ? { ...c, thumbnail: url } : c));
      fetchData();
    } catch (err: any) {
      showError(err.response?.data?.error || "Failed to save thumbnail", "Save Error");
    } finally {
      setSavingThumbnailSeed(null);
    }
  };

  const fetchData = async (manual = false) => {
    if (activeTab === 'presets' || activeTab === 'tool-admin' || activeTab === 'store') return;
    setLoading(true);
    try {
      const endpoint = activeTab === 'sets' ? 'profile-sets' : 
                       activeTab === 'vehicles' ? 'vehicles' : 
                       activeTab === 'base-accounts' ? 'base-accounts' :
                       activeTab;
      const res = await axios.get(`/api/admin/${endpoint}`);
      setData(res.data);
      if (manual) {
        showSuccess(`Successfully refreshed all ${activeTab.replace('-', ' ')} records.`, "Vault Updated");
      }
    } catch (err: any) {
      console.error(err);
      showError(err.response?.data?.error || "Could not synchronize with cloud databases.", "Sync Error");
    } finally {
      setLoading(false);
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleJsonFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (e.target.files && e.target.files[0]) {
      handleJsonFile(e.target.files[0]);
    }
  };

  const handleJsonFile = (file: File) => {
    if (!file) return;
    setFileName(file.name);
    setModalError(null);
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target?.result as string;
        // Verify it parses as JSON
        JSON.parse(text);
        setSetJsonText(text);
        
        // Auto-extract and set label if label is empty
        if (!setLabel.trim()) {
          const nameWithoutExt = file.name.replace(/\.json$/i, '');
          // Sanitize the filename to make it a nice clean identifier label (alphanumeric and underscores)
          const cleanLabel = nameWithoutExt.replace(/[^a-zA-Z0-9_]/g, '_');
          setSetLabel(cleanLabel);
        }
      } catch (err) {
        setModalError("Uploaded file is not a valid JSON structure.");
        setFileName(null);
        setSetJsonText('');
      }
    };
    reader.onerror = () => {
      setModalError("Failed to read file.");
      setFileName(null);
    };
    reader.readAsText(file);
  };

  const handleDeleteClick = (item: any) => {
    setDeleteTargetItem(item);
    setDeleteError(null);
    setIsDeleteModalOpen(true);
  };

  const handleDownloadProfileSet = async (setItem: any) => {
    if (!setItem?.id) return;
    setDownloadingSetId(setItem.id);
    try {
      const token = localStorage.getItem('token');
      const res = await axios.get(`/api/admin/profile-sets/${encodeURIComponent(setItem.id)}/download`, {
        responseType: 'blob',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      const safeName = String(setItem.label || 'profile_set').replace(/[^a-zA-Z0-9_-]/g, '_');
      const blob = new Blob([res.data], { type: 'application/json' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${safeName}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => window.URL.revokeObjectURL(url), 1000);
      showSuccess(`Downloaded "${setItem.label}" (${safeName}.json).`, "Download Complete");
    } catch (err: any) {
      let errMsg = "Failed to download profile set.";
      if (err?.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed?.error) errMsg = parsed.error;
        } catch (_) {}
      } else if (err?.response?.data?.error) {
        errMsg = err.response.data.error;
      } else if (err?.message) {
        errMsg = err.message;
      }
      showError(errMsg, "Download Failed");
    } finally {
      setDownloadingSetId(null);
    }
  };

  const handleResetDevice = async (user: any) => {
    try {
      await axios.delete(`/api/admin/users/${user.id}/reset-device`);
      showSuccess(`Device binding reset for ${user.email}`, "Device Unlinked");
    } catch (err: any) {
      showError(err.response?.data?.error || "Failed to reset device binding", "Reset Error");
    }
  };

  const handleToggleUserStatus = async (user: any) => {
    try {
      const nextState = !user.is_active;
      await axios.put(`/api/admin/users/${user.id}`, {
        role: user.role,
        is_active: nextState,
        telegram_id: user.telegram_id
      });
      showSuccess(
        nextState 
          ? `Account ${user.email} approved and activated!` 
          : `Account ${user.email} deactivated.`,
        nextState ? "Account Approved" : "Account Deactivated"
      );
      fetchData();
    } catch (err: any) {
      showError(err.response?.data?.error || "Failed to update account status", "Status Update Error");
    }
  };

  const handleToggleCosmeticStatus = async (cosmetic: any) => {
    try {
      const nextState = cosmetic.is_active === false;
      await axios.patch(`/api/admin/cosmetics/${cosmetic.id}`, {
        is_active: nextState
      });
      setData(prev => prev.map(row => row.id === cosmetic.id ? { ...row, is_active: nextState } : row));
      showSuccess(
        `Cosmetic "${cosmetic.key}" marked ${nextState ? 'Active' : 'Offline'}.`,
        "Cosmetic Updated"
      );
    } catch (err: any) {
      showError(err.response?.data?.error || "Failed to update cosmetic status", "Update Error");
    }
  };

  const handleTestBaseAccount = async (account: any) => {
    setTestingBaseId(account.id);
    try {
      const res = await axios.post('/api/admin/base-accounts/test', {
        email: account.email,
        password: account.password
      });
      showSuccess(res.data.message, "CarX Connection Verified");
    } catch (err: any) {
      showError(err.response?.data?.error || err.message || "Failed to verify connection", "Test Failed");
    } finally {
      setTestingBaseId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTargetItem) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      if (activeTab === 'cosmetics') {
        await axios.delete(`/api/admin/cosmetics/${deleteTargetItem.id}`);
        setData(prev => (Array.isArray(prev) ? prev.filter(x => x.id !== deleteTargetItem.id) : []));
        showSuccess(`Cosmetic key "${deleteTargetItem.key}" was successfully removed from databases.`, "Cosmetic Purged");
      } else if (activeTab === 'sets') {
        await axios.delete(`/api/admin/profile-sets/${deleteTargetItem.id}`);
        setData(prev => (Array.isArray(prev) ? prev.filter(x => x.id !== deleteTargetItem.id) : []));
        showSuccess(`Profile set "${deleteTargetItem.label}" was successfully removed from cloud sync vaults.`, "Profile Set Destroyed");
      } else if (activeTab === 'base-accounts') {
        await axios.delete(`/api/admin/base-accounts/${deleteTargetItem.id}`);
        setData(prev => (Array.isArray(prev) ? prev.filter(x => x.id !== deleteTargetItem.id) : []));
        showSuccess(`Base account "${deleteTargetItem.label}" was successfully deleted.`, "Base Account Removed");
      } else if (activeTab === 'users') {
        await axios.delete(`/api/admin/users/${deleteTargetItem.id}`);
        setData(prev => (Array.isArray(prev) ? prev.filter(x => x.id !== deleteTargetItem.id) : []));
        showSuccess(`User account "${deleteTargetItem.email}" has been terminated and purged.`, "Access Revoked");
      } else if (activeTab === 'vehicles') {
        await axios.delete(`/api/admin/vehicles/${deleteTargetItem.desc_id}`);
        setData(prev => (Array.isArray(prev) ? prev.filter(x => x.desc_id !== deleteTargetItem.desc_id) : []));
        showSuccess(`Vehicle metadata for "${deleteTargetItem.desc_id}" was deleted.`, "Metadata Purged");
      }
      setIsDeleteModalOpen(false);
      setDeleteTargetItem(null);
      fetchData();
    } catch (err: any) {
      const errMsg = err.response?.data?.error || "Failed to delete record";
      setDeleteError(errMsg);
      showError(errMsg, "Destruction Denied");
    } finally {
      setDeleting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (activeTab === 'cosmetics') {
        if (cosmeticsTab === 'single') {
          if (!singleKey.trim()) throw new Error("Key is required");
          const createRes = await axios.post('/api/admin/cosmetics', {
            key: singleKey.trim(),
            name: singleName.trim(),
            category: singleCategory
          });
          if (createRes.data) {
            setData(prev => [createRes.data, ...(Array.isArray(prev) ? prev.filter(x => x.key !== createRes.data.key) : [])]);
          }
          showSuccess(`Cosmetic key "${singleKey.trim()}" created successfully.`, "Cosmetic Added");
        } else {
          const items = parseCosmeticsSource(bulkText, defaultCategory);
          if (items.length === 0) throw new Error("No valid keys detected in your JSON/source paste.");
          await axios.post('/api/admin/cosmetics/bulk', { items });
          showSuccess(`Imported ${items.length} cosmetic items in bulk successfully.`, "Bulk Import Complete");
        }
      } else if (activeTab === 'sets') {
        let parsedJson;
        try {
          parsedJson = JSON.parse(setJsonText);
        } catch (err) {
          throw new Error("Invalid profile JSON format.");
        }
        const createRes = await axios.post('/api/admin/profile-sets', {
          label: setLabel.trim(),
          description: setDesc.trim(),
          file_content: parsedJson
        });
        if (createRes.data) {
          setData(prev => [createRes.data, ...(Array.isArray(prev) ? prev.filter(x => x.id !== createRes.data.id) : [])]);
        }
        showSuccess(`Profile set "${setLabel.trim()}" uploaded and synchronized successfully.`, "Profile Set Created");
      } else if (activeTab === 'base-accounts') {
        if (!baseLabel.trim() || !baseEmail.trim() || !basePassword.trim()) {
          throw new Error("Label, Email, and Password are required for Base Accounts.");
        }
        const mergedGallery = Array.from(
          new Set([
            ...(baseCoverUrl.trim() ? [baseCoverUrl.trim()] : []),
            ...baseGalleryUrls,
          ])
        );
        const createRes = await axios.post('/api/admin/base-accounts', {
          label: baseLabel.trim(),
          email: baseEmail.trim(),
          password: basePassword.trim(),
          description: baseDesc.trim(),
          price: Number(basePrice) >= 0 ? Number(basePrice) : 150,
          cover_image: baseCoverUrl.trim() || mergedGallery[0] || undefined,
          gallery_images: mergedGallery,
        });
        if (createRes.data) {
          setData(prev => [createRes.data, ...(Array.isArray(prev) ? prev.filter(x => x.id !== createRes.data.id) : [])]);
        }
        showSuccess(`Base source account "${baseLabel.trim()}" registered and added to Client Store!`, "Base Account Added");
      } else if (activeTab === 'users') {
        if (!userEmail.trim() || !userPassword) throw new Error("Email and Password are required.");
        const createRes = await axios.post('/api/auth/register', {
          email: userEmail.trim(),
          password: userPassword,
          telegram_id: userTelegram.trim()
        });
        const newUser = createRes.data?.user || createRes.data;
        if (newUser && newUser.email) {
          setData(prev => [newUser, ...(Array.isArray(prev) ? prev.filter(x => x.email !== newUser.email) : [])]);
        }
        showSuccess(`Reseller account "${userEmail.trim()}" created successfully.`, "Reseller Access Authorized");
      } else if (activeTab === 'vehicles') {
        if (!vDescId.trim()) throw new Error("Vehicle ID is required.");
        const createRes = await axios.post('/api/admin/vehicles', {
          desc_id: vDescId.trim(),
          thumbnail_url: vThumbUrl.trim()
        });
        if (createRes.data) {
          setData(prev => [createRes.data, ...(Array.isArray(prev) ? prev.filter(x => x.desc_id !== createRes.data.desc_id) : [])]);
        }
        showSuccess(`Metadata for vehicle "${vDescId.trim()}" updated successfully.`, "Vehicle Registry Updated");
      }
      
      // Reset forms and close modal
      setIsModalOpen(false);
      setSingleKey('');
      setSingleName('');
      setBulkText('');
      setUserEmail('');
      setUserPassword('');
      setUserTelegram('');
      setSetLabel('');
      setSetDesc('');
      setSetJsonText('');
      setBaseLabel('');
      setBaseEmail('');
      setBasePassword('');
      setBaseDesc('');
      setBasePrice('150');
      setBaseCoverUrl('');
      setBaseGalleryUrls([]);
      setVDescId('');
      setVThumbUrl('');
      setFileName(null);
      setDragActive(false);
      fetchData();
    } catch (err: any) {
      const errMsg = err.response?.data?.error || err.message;
      setModalError(errMsg);
      showError(errMsg, "Action Failed");
    } finally {
      setSaving(false);
    }
  };

  const filteredData = data.filter(item => {
    if (!filterText && !(activeTab === 'cosmetics' && cosmeticCategoryFilter !== 'all')) return true;
    const term = filterText.toLowerCase();
    if (activeTab === 'users') {
      return item.email?.toLowerCase().includes(term) || item.role?.toLowerCase().includes(term);
    }
    if (activeTab === 'sets') {
      return item.label?.toLowerCase().includes(term) || item.description?.toLowerCase().includes(term);
    }
    if (activeTab === 'base-accounts') {
      return item.label?.toLowerCase().includes(term) || item.email?.toLowerCase().includes(term) || item.description?.toLowerCase().includes(term);
    }
    if (activeTab === 'cosmetics') {
      if (cosmeticCategoryFilter !== 'all' && String(item.category || '').toLowerCase() !== cosmeticCategoryFilter) {
        return false;
      }
      if (!term) return true;
      return item.key?.toLowerCase().includes(term) || item.name?.toLowerCase().includes(term) || item.category?.toLowerCase().includes(term);
    }
    if (activeTab === 'vehicles') {
      return item.desc_id?.toLowerCase().includes(term);
    }
    if (activeTab === 'logs') {
      return item.action?.toLowerCase().includes(term) || item.users?.email?.toLowerCase().includes(term) || item.message?.toLowerCase().includes(term);
    }
    return true;
  });

  // Bulk parser preview helper
  const previewItems = bulkText ? parseCosmeticsSource(bulkText, defaultCategory) : [];

  return (
    <div className="flex h-screen bg-[#050505] text-[#e0e0e0] font-sans overflow-hidden">
      {/* Sidebar Overlay */}
      {sidebarOpen && (
        <div 
          className="fixed inset-0 bg-black/60 z-40 md:hidden" 
          onClick={() => setSidebarOpen(false)} 
        />
      )}

      {/* Sidebar */}
      <aside className={`fixed inset-y-0 left-0 z-50 w-64 bg-[#0a0a0a] border-r border-[#1a1a1a] flex flex-col transition-transform duration-300 md:static md:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="p-6 border-b border-[#1a1a1a] flex flex-col">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-[#111] border border-[#d4af37]/40 rounded-lg">
                <ShieldCheck className="text-[#d4af37] w-6 h-6" />
              </div>
              <h1 className="font-serif text-xl italic text-white tracking-tight">Admin <span className="block text-[10px] font-sans not-italic uppercase tracking-[0.2em] opacity-40">Command</span></h1>
            </div>
            <button 
              className="md:hidden p-1 text-white/40 hover:text-white transition-colors"
              onClick={() => setSidebarOpen(false)}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-2 overflow-y-auto">
          {[
            { id: 'store', name: 'Client Store', icon: Store },
            { id: 'users', name: 'User Directory', icon: Users },
            { id: 'sets', name: 'Profile Sets', icon: Files },
            { id: 'base-accounts', name: 'Base Accounts', icon: Server },
            { id: 'tool-admin', name: 'Backup & Restore Admin', icon: Archive },
            { id: 'vehicles', name: 'Vehicle Registry', icon: Car },
            { id: 'presets', name: 'Currency Presets', icon: Coins },
            { id: 'cosmetics', name: 'Cosmetic Vault', icon: Palette },
            { id: 'logs', name: 'Audit Stream', icon: History },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id as any);
                setFilterText('');
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg font-medium transition-all ${
                activeTab === tab.id 
                  ? 'bg-[#161616] border border-[#222] text-white shadow-xl' 
                  : 'text-white/40 hover:text-white hover:bg-[#111]'
              }`}
            >
              <tab.icon className={`w-5 h-5 ${activeTab === tab.id ? 'text-[#d4af37]' : ''}`} />
              {tab.name}
            </button>
          ))}
        </nav>

        <div className="p-4 border-t border-[#1a1a1a] space-y-1.5">
          <Link
            to="/"
            onClick={() => setSidebarOpen(false)}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-white/60 hover:text-[#d4af37] hover:bg-[#111] rounded-lg font-medium text-sm transition-all"
          >
            <ExternalLink className="w-4 h-4" />
            View Client Store
          </Link>
          <button 
            onClick={() => {
              setSidebarOpen(false);
              logout();
            }}
            className="w-full flex items-center gap-3 px-4 py-3 text-white/30 hover:text-red-400 hover:bg-red-950/20 rounded-lg font-medium transition-all"
          >
            <LogOut className="w-5 h-5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto bg-[#050505] p-4 md:p-8">
        <div className="max-w-6xl mx-auto">
          {/* Mobile Header */}
          <div className="md:hidden flex items-center justify-between p-4 mb-6 bg-[#0a0a0a] border border-[#1a1a1a] rounded-xl">
            <div className="flex items-center gap-3">
              <button 
                onClick={() => setSidebarOpen(true)}
                className="w-11 h-11 flex items-center justify-center bg-[#111] border border-[#222] rounded-lg text-white/60 hover:text-[#d4af37] transition-all"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="font-serif italic text-base text-white">Admin Command</span>
            </div>
            <div className="flex items-center space-x-1.5">
              <div className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse"></div>
              <span className="text-[8px] uppercase tracking-widest font-bold text-red-500/80">Secure</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
            <div>
              <h1 className="text-2xl md:text-3xl font-serif italic text-white tracking-tight capitalize">
                {activeTab === 'store'
                  ? 'Client Storefront & Access Control'
                  : activeTab === 'tool-admin'
                  ? 'Backup & Restore Tool Administration'
                  : `${activeTab.replace('-', ' ')} Protocol`}
              </h1>
              <p className="text-white/30 mt-1 text-xs md:text-sm italic">
                {activeTab === 'store'
                  ? 'Control which profile sets and tools appear in the client store, manage reseller access, pricing, and client orders.'
                  : activeTab === 'tool-admin'
                  ? 'Administer Backup & Restore privileges, inspect global backup snapshots, download saves, and execute restores.'
                  : 'Managing system integrity and reseller directives.'}
              </p>
            </div>
            <div className="flex gap-3 justify-end">
              {activeTab !== 'store' && (
                <button 
                  onClick={() => fetchData(true)}
                  className="w-11 h-11 flex items-center justify-center bg-[#111] border border-[#1a1a1a] rounded-lg text-white/40 hover:text-[#d4af37] transition-all shadow-xl"
                >
                  <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin text-[#d4af37]' : ''}`} />
                </button>
              )}
              {activeTab !== 'logs' && activeTab !== 'presets' && activeTab !== 'tool-admin' && activeTab !== 'store' && (
                <button 
                  onClick={() => { 
                    setModalError(null); 
                    setFileName(null);
                    setDragActive(false);
                    setSingleKey('');
                    setSingleName('');
                    setBulkText('');
                    setUserEmail('');
                    setUserPassword('');
                    setUserTelegram('');
                    setSetLabel('');
                    setSetDesc('');
                    setSetJsonText('');
                    setIsModalOpen(true); 
                  }}
                  className="flex items-center gap-2 px-5 py-3 bg-[#d4af37] hover:bg-[#c4a030] text-black rounded-lg font-bold shadow-lg shadow-[#d4af37]/5 transition-all active:scale-95 text-xs uppercase tracking-widest"
                >
                  <Plus className="w-5 h-5" />
                  Add Record
                </button>
              )}
            </div>
          </div>

          {activeTab === 'store' ? (
            <StoreControlManager />
          ) : activeTab === 'presets' ? (
            <CurrencyPresetManager />
          ) : activeTab === 'tool-admin' ? (
            <ToolAdministrationManager />
          ) : (
          <div className="bg-[#0a0a0a] border border-[#1a1a1a] rounded-2xl shadow-2xl overflow-hidden flex flex-col">

            <div className="px-4 md:px-8 py-4 border-b border-[#1a1a1a] bg-[#0d0d0d] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full sm:w-auto">
                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-white/20 w-4 h-4" />
                  <input 
                    type="text" 
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder={activeTab === 'vehicles' ? "Filter car name or Seed ID..." : "Filter encrypted records..."}
                    className="w-full pl-10 pr-4 py-2 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50"
                  />
                </div>

                {activeTab === 'vehicles' && (
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] uppercase font-bold text-white/40 tracking-wider hidden md:inline">Source Vault:</span>
                    <select
                      value={selectedVaultLabel}
                      onChange={(e) => setSelectedVaultLabel(e.target.value)}
                      className="px-3 py-2 bg-[#050505] border border-[#222] rounded-lg text-xs text-white font-bold outline-none focus:border-[#d4af37]/50 cursor-pointer"
                    >
                      {allSets.map((s) => (
                        <option key={s.id || s.label} value={s.label}>
                          {s.label} ({s.description || 'Profile Vault'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3 justify-between sm:justify-end">
                {activeTab === 'vehicles' && (
                  <div className="flex items-center bg-[#050505] border border-[#222] p-1 rounded-lg">
                    <button
                      onClick={() => setVehicleViewMode('vault')}
                      className={`px-3 py-1.5 rounded text-xs font-bold transition-all flex items-center gap-1.5 ${
                        vehicleViewMode === 'vault' ? 'bg-[#d4af37] text-black shadow' : 'text-white/40 hover:text-white'
                      }`}
                    >
                      <Grid className="w-3.5 h-3.5" />
                      <span>Vault Sync</span>
                    </button>
                    <button
                      onClick={() => setVehicleViewMode('table')}
                      className={`px-3 py-1.5 rounded text-xs font-bold transition-all flex items-center gap-1.5 ${
                        vehicleViewMode === 'table' ? 'bg-[#d4af37] text-black shadow' : 'text-white/40 hover:text-white'
                      }`}
                    >
                      <Table className="w-3.5 h-3.5" />
                      <span>Database Records</span>
                    </button>
                  </div>
                )}
                {activeTab === 'cosmetics' && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {['all', 'avatar', 'banner', 'frame', 'plate', 'emoji', 'rim'].map((cat) => {
                      const count = cat === 'all'
                        ? data.length
                        : data.filter((d) => String(d.category || '').toLowerCase() === cat).length;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCosmeticCategoryFilter(cat)}
                          className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border transition-all ${
                            cosmeticCategoryFilter === cat
                              ? 'bg-[#d4af37] text-black border-[#d4af37]'
                              : 'bg-[#050505] text-white/50 border-[#222] hover:text-white'
                          }`}
                        >
                          {cat} ({count})
                        </button>
                      );
                    })}
                  </div>
                )}
                <span className="text-[10px] font-mono text-[#d4af37] bg-[#d4af37]/10 px-2.5 py-1 rounded uppercase tracking-wider hidden lg:inline">Status: Synchronized</span>
              </div>
            </div>

            {/* If Vehicles Tab and Vault View Mode is active */}
            {activeTab === 'vehicles' && vehicleViewMode === 'vault' ? (
              <div className="p-6">
                {loadingVaultCars ? (
                  <div className="py-20 flex flex-col items-center justify-center gap-3 text-white/30 font-mono text-xs">
                    <Loader2 className="w-8 h-8 animate-spin text-[#d4af37]" />
                    <p>Parsing vehicle structures from source profile vault [{selectedVaultLabel}]...</p>
                  </div>
                ) : sourceVaultCars.length === 0 ? (
                  <div className="py-16 text-center text-white/30 font-mono text-xs">
                    No cars detected in profile set [{selectedVaultLabel}]. Please ensure profile data contains car entries.
                  </div>
                ) : (
                  <div>
                    <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-white/40 font-mono">
                      <span>Source Profile: <strong className="text-white">{selectedVaultLabel}</strong> ({sourceVaultCars.length} Cars Loaded)</span>
                      <span className="text-[11px] text-[#d4af37]">Paste image URLs below & click Save to bind thumbnails by Seed ID</span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      {sourceVaultCars
                        .filter(car => 
                          car.name.toLowerCase().includes(filterText.toLowerCase()) || 
                          car.key.toLowerCase().includes(filterText.toLowerCase()) || 
                          car.descId.toLowerCase().includes(filterText.toLowerCase()) ||
                          String(car.id || '').toLowerCase().includes(filterText.toLowerCase())
                        )
                        .map((car) => {
                          const currentUrl = thumbnailDrafts[car.key] !== undefined ? thumbnailDrafts[car.key] : (car.thumbnail || '');
                          return (
                            <div key={car.key} className="bg-[#0d0d0d] border border-[#1c1c1c] hover:border-[#d4af37]/40 rounded-2xl p-4 transition-all flex flex-col justify-between group shadow-xl">
                              <div>
                                {/* Thumbnail Box */}
                                <div className="w-full h-40 rounded-xl bg-black/60 border border-white/5 overflow-hidden relative flex items-center justify-center mb-3">
                                  {currentUrl ? (
                                    <img 
                                      src={currentUrl} 
                                      alt={car.name} 
                                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                      onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                      referrerPolicy="no-referrer"
                                    />
                                  ) : (
                                    <div className="flex flex-col items-center gap-1.5 text-white/20">
                                      <Car className="w-10 h-10 stroke-1" />
                                      <span className="text-[9px] font-mono tracking-widest uppercase">No Thumbnail Assigned</span>
                                    </div>
                                  )}
                                  <div className="absolute top-2 left-2 bg-black/80 backdrop-blur-md px-2 py-0.5 rounded border border-white/10 text-[9px] font-mono text-[#d4af37] font-bold">
                                    ID #{car.id || car.key}
                                  </div>
                                </div>

                                {/* Car Info */}
                                <div className="mb-3">
                                  <h3 className="font-bold text-white text-sm truncate">{car.name}</h3>
                                  <p className="text-[10px] font-mono text-white/30 truncate">Model ID: {car.descId}</p>
                                </div>

                                {/* Specs */}
                                <div className="flex flex-wrap gap-1.5 mb-4">
                                  {car.specs?.engine && <span className="text-[9px] px-2 py-0.5 rounded bg-white/5 border border-white/5 text-white/60">Engine: {car.specs.engine}</span>}
                                  {car.specs?.body && <span className="text-[9px] px-2 py-0.5 rounded bg-white/5 border border-white/5 text-white/60">Body: {car.specs.body}</span>}
                                </div>
                              </div>

                              {/* Action Row */}
                              <div className="space-y-1.5 pt-3 border-t border-[#1a1a1a]">
                                <label className="text-[9px] uppercase tracking-widest text-white/40 font-bold flex items-center justify-between">
                                  <span>Thumbnail Image</span>
                                  <span className="text-[9px] text-[#d4af37]">Upload or Paste Link</span>
                                </label>
                                <div className="flex gap-2 items-center">
                                  <input 
                                    type="file" 
                                    accept="image/*" 
                                    id={`file-upload-${car.key}`} 
                                    className="hidden" 
                                    onChange={(e) => {
                                      const file = e.target.files?.[0];
                                      if (file) handleCarCardFileUpload(car.key, car.name, file, car.descId, car.id);
                                      e.target.value = '';
                                    }}
                                  />
                                  <label
                                    htmlFor={`file-upload-${car.key}`}
                                    className={`px-3 py-2 bg-[#d4af37]/10 hover:bg-[#d4af37]/20 border border-[#d4af37]/30 text-[#d4af37] rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
                                      uploadingSeedKey === car.key ? 'opacity-50 pointer-events-none' : ''
                                    }`}
                                    title="Upload file directly to Supabase Storage ('images' bucket)"
                                  >
                                    {uploadingSeedKey === car.key ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#d4af37]" />
                                    ) : (
                                      <Upload className="w-3.5 h-3.5 text-[#d4af37]" />
                                    )}
                                    <span>{uploadingSeedKey === car.key ? 'Uploading...' : 'Upload'}</span>
                                  </label>

                                  <input 
                                    type="text"
                                    value={currentUrl}
                                    onChange={(e) => setThumbnailDrafts({ ...thumbnailDrafts, [car.key]: e.target.value })}
                                    placeholder="Supabase image URL or paste link..."
                                    className="w-full px-3 py-2 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50 font-mono"
                                  />

                                  <button
                                    type="button"
                                    onClick={() => handleSaveCarThumbnail(car.key, car.name, car.descId, car.id)}
                                    disabled={savingThumbnailSeed === car.key}
                                    className="px-3.5 py-2 bg-[#d4af37] hover:bg-[#c4a030] text-black font-bold text-xs uppercase tracking-wider rounded-lg transition-all flex items-center justify-center shrink-0 shadow-lg"
                                    title="Save Thumbnail Link"
                                  >
                                    {savingThumbnailSeed === car.key ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#0c0c0c] border-b border-[#1a1a1a]">
                  <tr className="text-[10px] uppercase tracking-[0.2em] text-white/30">
                    {activeTab === 'users' && (
                      <>
                        <th className="px-8 py-4 font-semibold">User</th>
                        <th className="px-8 py-4 font-semibold">Role</th>
                        <th className="px-8 py-4 font-semibold text-center">Security</th>
                        <th className="px-8 py-4 font-semibold text-right">Created</th>
                      </>
                    )}
                    {activeTab === 'sets' && (
                      <>
                        <th className="px-8 py-4 font-semibold">Label</th>
                        <th className="px-8 py-4 font-semibold">Vault Path</th>
                        <th className="px-8 py-4 font-semibold">Directives</th>
                        <th className="px-8 py-4 font-semibold text-right">Created</th>
                      </>
                    )}
                    {activeTab === 'base-accounts' && (
                      <>
                        <th className="px-8 py-4 font-semibold">Base Profile Name</th>
                        <th className="px-8 py-4 font-semibold">CarX Account Email & Password</th>
                        <th className="px-8 py-4 font-semibold">Directives / Description</th>
                        <th className="px-8 py-4 font-semibold text-center">Connection Test</th>
                      </>
                    )}
                    {activeTab === 'cosmetics' && (
                      <>
                        <th className="px-8 py-4 font-semibold">Key Identifier</th>
                        <th className="px-8 py-4 font-semibold">Asset Name</th>
                        <th className="px-8 py-4 font-semibold">Class/Category</th>
                        <th className="px-8 py-4 font-semibold text-center">Auth</th>
                      </>
                    )}
                    {activeTab === 'vehicles' && (
                      <>
                        <th className="px-8 py-4 font-semibold">Preview</th>
                        <th className="px-8 py-4 font-semibold">Car Seed ID / Model ID</th>
                        <th className="px-8 py-4 font-semibold">Metadata Path</th>
                        <th className="px-8 py-4 font-semibold text-right">Registered</th>
                      </>
                    )}
                    {activeTab === 'logs' && (
                      <>
                        <th className="px-8 py-4 font-semibold">Operator</th>
                        <th className="px-8 py-4 font-semibold">Command</th>
                        <th className="px-8 py-4 font-semibold text-center">Result</th>
                        <th className="px-8 py-4 font-semibold text-right">Cycle</th>
                      </>
                    )}
                    {activeTab !== 'logs' && <th className="px-8 py-4 font-semibold text-right">Op</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#141414] text-xs font-mono text-white/60">
                  {filteredData.map((item, idx) => (
                    <tr key={idx} className="hover:bg-[#111] transition-colors">
                      {activeTab === 'users' && (
                        <>
                          <td className="px-8 py-4 text-white font-bold">{item.email}</td>
                          <td className="px-8 py-4">
                            <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase ${item.role === 'admin' ? 'bg-red-900/30 text-red-500 border border-red-800' : 'bg-blue-900/30 text-blue-400 border border-blue-800'}`}>
                              {item.role}
                            </span>
                          </td>
                          <td className="px-8 py-4 text-center">
                            <div className="inline-flex items-center gap-2">
                              <div className={`w-2 h-2 rounded-full ${item.is_active ? 'bg-green-500 shadow-sm shadow-green-500/50' : 'bg-amber-500 animate-pulse'}`}></div>
                              <span className={`text-[10px] uppercase font-bold tracking-wider ${item.is_active ? 'text-green-400' : 'text-amber-400'}`}>
                                {item.is_active ? 'Approved' : 'Pending'}
                              </span>
                            </div>
                          </td>
                          <td className="px-8 py-4 text-right text-white/30">{new Date(item.created_at).toLocaleDateString()}</td>
                        </>
                      )}
                      {activeTab === 'sets' && (
                        <>
                          <td className="px-8 py-4 text-white font-bold">{item.label}</td>
                          <td className="px-8 py-4 text-white/30 truncate max-w-[200px]">{item.storage_path}</td>
                          <td className="px-8 py-4 italic text-white/40">{item.description || '-'}</td>
                          <td className="px-8 py-4 text-right text-white/30">{new Date(item.created_at).toLocaleDateString()}</td>
                        </>
                      )}
                      {activeTab === 'base-accounts' && (
                        <>
                          <td className="px-8 py-4 text-white font-bold">
                            <div className="flex items-center gap-3">
                              <div className="w-16 h-11 rounded-lg overflow-hidden bg-[#111] border border-[#222] shrink-0 relative flex items-center justify-center">
                                {item.cover_image ? (
                                  <img
                                    src={item.cover_image}
                                    alt={item.label}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <Server className="w-4 h-4 text-[#d4af37]" />
                                )}
                                {Array.isArray(item.gallery_images) && item.gallery_images.length > 0 && (
                                  <span className="absolute bottom-0.5 right-0.5 px-1 py-0.2 bg-black/80 text-[#d4af37] text-[8px] font-mono rounded border border-[#d4af37]/30">
                                    {item.gallery_images.length} img{item.gallery_images.length > 1 ? 's' : ''}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-col gap-1">
                                <span>{item.label}</span>
                                <label className="inline-flex items-center gap-1 text-[10px] text-[#d4af37] hover:underline cursor-pointer font-semibold">
                                  {uploadingBaseCoverId === item.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Upload className="w-3 h-3" />
                                  )}
                                  <span>
                                    {uploadingBaseCoverId === item.id
                                      ? 'Uploading...'
                                      : 'Upload Inventory Photos'}
                                  </span>
                                  <input
                                    type="file"
                                    multiple
                                    accept="image/png,image/jpeg,image/webp"
                                    className="hidden"
                                    onChange={(e) => {
                                      if (e.target.files && e.target.files.length > 0) {
                                        handleBaseAccountRowCoverUpload(item, e.target.files);
                                      }
                                      e.target.value = '';
                                    }}
                                  />
                                </label>
                              </div>
                            </div>
                          </td>
                          <td className="px-8 py-4 text-white font-mono">
                            <div className="flex flex-col">
                              <span className="text-white font-bold">{item.email}</span>
                              <span className="text-white/40 text-[10px]">Pass: •••••••• · Store Price: ₱{item.price ?? 150}</span>
                            </div>
                          </td>
                          <td className="px-8 py-4 italic text-white/40">{item.description || 'Client Store & Reseller Source Account'}</td>
                          <td className="px-8 py-4 text-center">
                            <button
                              type="button"
                              onClick={() => handleTestBaseAccount(item)}
                              disabled={testingBaseId === item.id}
                              className="px-3 py-1.5 bg-[#111] hover:bg-[#1a1a1a] border border-[#d4af37]/40 text-[#d4af37] hover:text-white rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all inline-flex items-center gap-1.5 active:scale-95"
                            >
                              {testingBaseId === item.id ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[#d4af37]" /> : <CheckCircle2 className="w-3.5 h-3.5 text-[#d4af37]" />}
                              <span>{testingBaseId === item.id ? 'Verifying...' : 'Test Login'}</span>
                            </button>
                          </td>
                        </>
                      )}
                      {activeTab === 'cosmetics' && (
                        <>
                          <td className="px-8 py-4 text-white font-semibold">
                            <div className="flex flex-col gap-0.5">
                              <span>{item.key}</span>
                              {item.key && !String(item.key).startsWith('unlock_') && (
                                <span className="text-[10px] font-mono text-[#d4af37]/70">
                                  BP Key: unlock_{item.key}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-8 py-4">{item.name || '-'}</td>
                          <td className="px-8 py-4 text-[#d4af37]/60 uppercase tracking-widest text-[9px]">{item.category}</td>
                          <td className="px-8 py-4 text-center">
                            <button
                              type="button"
                              onClick={() => handleToggleCosmeticStatus(item)}
                              className={`px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider border transition-all ${
                                item.is_active !== false
                                  ? 'bg-green-950/30 text-green-400 border-green-800/50 hover:bg-green-950/50'
                                  : 'bg-red-950/30 text-red-400 border-red-800/50 hover:bg-red-950/50'
                              }`}
                              title="Click to toggle Active / Offline"
                            >
                              {item.is_active !== false ? 'Active' : 'Offline'}
                            </button>
                          </td>
                        </>
                      )}
                      {activeTab === 'vehicles' && (
                        <>
                          <td className="px-8 py-4">
                            <div className="w-10 h-10 rounded-lg bg-[#111] border border-[#222] overflow-hidden">
                              {item.thumbnail_url ? (
                                <img src={item.thumbnail_url} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-white/5 font-bold">NA</div>
                              )}
                            </div>
                          </td>
                          <td className="px-8 py-4 text-white font-bold">{item.desc_id}</td>
                          <td className="px-8 py-4 text-white/40 truncate max-w-[300px]">{item.thumbnail_url || 'No Thumbnail'}</td>
                          <td className="px-8 py-4 text-right text-white/30">{new Date(item.created_at).toLocaleDateString()}</td>
                        </>
                      )}
                      {activeTab === 'logs' && (
                        <>
                          <td className="px-8 py-4 text-white">{item.users?.email || 'System'}</td>
                          <td className="px-8 py-4 text-[#d4af37]/80">{item.action}</td>
                          <td className="px-8 py-4 text-center">
                            <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase ${
                              item.status === 'success' ? 'bg-green-900/30 text-green-500 border border-green-800' : 
                              item.status === 'error' ? 'bg-red-900/30 text-red-500 border border-red-800' : 'bg-yellow-900/30 text-yellow-500 border border-yellow-800'
                            }`}>
                              {item.status}
                            </span>
                          </td>
                          <td className="px-8 py-4 text-right text-white/30">{new Date(item.created_at).toLocaleTimeString()}</td>
                        </>
                      )}
                      {activeTab !== 'logs' && (
                        <td className="px-4 md:px-8 py-3 text-right whitespace-nowrap">
                          {activeTab === 'sets' && (
                            <button
                              type="button"
                              onClick={() => handleDownloadProfileSet(item)}
                              disabled={downloadingSetId === item.id}
                              className="px-3 py-1.5 rounded-lg font-bold text-xs inline-flex items-center gap-1.5 bg-[#d4af37]/10 hover:bg-[#d4af37]/20 border border-[#d4af37]/30 text-[#d4af37] hover:text-white active:scale-95 transition-all mr-2 disabled:opacity-50"
                              title="Download Profile Set JSON"
                            >
                              {downloadingSetId === item.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                              <span>{downloadingSetId === item.id ? 'Downloading...' : 'Download'}</span>
                            </button>
                          )}
                          {activeTab === 'users' && (
                            <>
                              <button 
                                onClick={() => handleToggleUserStatus(item)}
                                className={`px-3 py-1.5 rounded-lg font-bold text-xs inline-flex items-center gap-1.5 active:scale-95 transition-all mr-2 ${
                                  item.is_active 
                                    ? 'text-yellow-500/60 hover:text-yellow-400 hover:bg-yellow-500/10 border border-yellow-500/20' 
                                    : 'bg-green-500/20 text-green-400 hover:bg-green-500/30 border border-green-500/40 shadow-lg animate-pulse'
                                }`}
                                title={item.is_active ? "Deactivate User Account" : "Approve & Activate Account"}
                              >
                                {item.is_active ? (
                                  <>
                                    <X className="w-3.5 h-3.5" />
                                    <span>Lock</span>
                                  </>
                                ) : (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5 text-green-400" />
                                    <span>Approve</span>
                                  </>
                                )}
                              </button>
                              <button 
                                onClick={() => handleResetDevice(item)}
                                className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-[#d4af37]/40 hover:text-[#d4af37] hover:bg-[#d4af37]/10 active:scale-90 transition-all mr-2"
                                title="Reset Device Binding"
                              >
                                <RefreshCw className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          <button 
                            onClick={() => handleDeleteClick(item)}
                            className="w-11 h-11 inline-flex items-center justify-center rounded-lg text-red-500/40 hover:text-red-400 hover:bg-red-500/10 active:scale-90 transition-all"
                            title="Delete Record"
                          >
                            <Trash2 className="w-5 h-5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {filteredData.length === 0 && (
                    <tr>
                      <td colSpan={activeTab === 'logs' ? 4 : 5} className="px-8 py-20 text-center text-white/10 italic font-serif text-lg">
                        Zero encrypted records detected.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            )}
            <div className="p-4 border-t border-[#1a1a1a] flex justify-center bg-[#0d0d0d]">
              <button className="text-[10px] uppercase tracking-[0.2em] text-white/20 hover:text-white transition-colors">Archive Access Protocol v2.5</button>
            </div>
          </div>
          )}
        </div>

      </main>

      {/* Dynamic Pop-up Modal Form */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsModalOpen(false)}
              className="fixed inset-0 bg-black/85 backdrop-blur-md" 
            />

            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              transition={{ type: 'spring', duration: 0.4 }}
              className="relative w-full max-w-2xl bg-[#0a0a0a] border border-[#1a1a1a] rounded-xl overflow-hidden shadow-2xl z-10 text-[#e0e0e0] font-sans"
            >
              {/* Header */}
              <div className="px-6 py-4 border-b border-[#1a1a1a] flex items-center justify-between bg-[#0d0d0d]">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 bg-[#111] border border-[#d4af37]/40 rounded">
                    <ShieldCheck className="text-[#d4af37] w-4 h-4" />
                  </div>
                  <h3 className="font-serif italic text-lg text-white">
                    Add Record: {
                      activeTab === 'cosmetics' ? 'Cosmetics Sync' : 
                      activeTab === 'sets' ? 'Profile Set' : 
                      activeTab === 'vehicles' ? 'Vehicle Metadata' :
                      'Reseller Account'
                    }
                  </h3>
                </div>
                <button 
                  onClick={() => setIsModalOpen(false)}
                  className="text-white/40 hover:text-white transition-colors p-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Form Content */}
              <form onSubmit={handleSave}>
                <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto">
                  {modalError && (
                    <div className="p-3 bg-red-950/20 border border-red-800/60 text-red-400 rounded-lg text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                      <span>{modalError}</span>
                    </div>
                  )}
                  
                  {/* --- COSMETICS SPECIAL VIEW --- */}
                  {activeTab === 'cosmetics' && (
                    <div className="space-y-4">
                      {/* Tabs */}
                      <div className="flex border-b border-[#1a1a1a] pb-2 gap-4">
                        <button
                          type="button"
                          onClick={() => setCosmeticsTab('single')}
                          className={`pb-2 px-1 text-xs uppercase tracking-widest font-bold border-b-2 transition-all ${cosmeticsTab === 'single' ? 'border-[#d4af37] text-white' : 'border-transparent text-white/40'}`}
                        >
                          Single Key Entry
                        </button>
                        <button
                          type="button"
                          onClick={() => setCosmeticsTab('bulk')}
                          className={`pb-2 px-1 text-xs uppercase tracking-widest font-bold border-b-2 transition-all ${cosmeticsTab === 'bulk' ? 'border-[#d4af37] text-white' : 'border-transparent text-white/40'}`}
                        >
                          Bulk Source Sync (JSON / Raw)
                        </button>
                      </div>

                      {cosmeticsTab === 'single' ? (
                        <div className="space-y-4 pt-2">
                          <div>
                            <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Key Identifier</label>
                            <input 
                              type="text" 
                              required
                              value={singleKey}
                              onChange={(e) => setSingleKey(e.target.value)}
                              placeholder="e.g. unlock_banner_champion_4"
                              className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50 font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Display Name (Optional)</label>
                            <input 
                              type="text" 
                              value={singleName}
                              onChange={(e) => setSingleName(e.target.value)}
                              placeholder="e.g. Champion Banner 4"
                              className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Category</label>
                            <select 
                              value={singleCategory}
                              onChange={(e) => setSingleCategory(e.target.value)}
                              className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50"
                            >
                              <option value="avatar">Avatar</option>
                              <option value="banner">Banner</option>
                              <option value="frame">Frame</option>
                              <option value="plate">Plate</option>
                              <option value="emoji">Emoji</option>
                              <option value="rim">Rim</option>
                            </select>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-4 pt-2">
                          <div className="flex gap-3 bg-[#111] p-3 border border-yellow-900/20 rounded-lg text-xs text-white/60 items-start">
                            <AlertCircle className="w-5 h-5 text-[#d4af37]/80 shrink-0 mt-0.5" />
                            <div className="space-y-1">
                              <p className="font-bold text-white">How does Source Sync work?</p>
                              <p className="leading-relaxed">Paste raw key lists, <code className="font-mono text-[10px] bg-[#050505] px-1 text-[#d4af37]">cosmetic_keys</code> arrays, <code className="font-mono text-[10px] bg-[#050505] px-1 text-[#d4af37]">battle_pass_event_rewards</code>, <code className="font-mono text-[10px] bg-[#050505] px-1 text-[#d4af37]">profile_customization_set</code>, or a full CarX profile JSON. Categories (<span className="text-white">avatar</span>, <span className="text-white">banner</span>, <span className="text-white">frame</span>, <span className="text-white">plate</span>, <span className="text-white">emoji</span>, <span className="text-white">rim</span>) are auto-detected.</p>
                            </div>
                          </div>

                          <div>
                            <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Default Category (for un-matched keys)</label>
                            <select 
                              value={defaultCategory}
                              onChange={(e) => setDefaultCategory(e.target.value)}
                              className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50"
                            >
                              <option value="avatar">Avatar</option>
                              <option value="banner">Banner</option>
                              <option value="frame">Frame</option>
                              <option value="plate">Plate</option>
                              <option value="emoji">Emoji</option>
                              <option value="rim">Rim</option>
                            </select>
                          </div>

                          <div>
                            <div className="flex justify-between items-center mb-1.5">
                              <label className="block text-[10px] uppercase tracking-widest text-white/40 font-bold">Paste Raw Source JSON or List</label>
                              {previewItems.length > 0 && (
                                <span className="text-[10px] font-mono text-green-400 font-bold">{previewItems.length} Key(s) Parsed Successfully</span>
                              )}
                            </div>
                            <textarea 
                              required
                              rows={8}
                              value={bulkText}
                              onChange={(e) => setBulkText(e.target.value)}
                              placeholder={`Paste source here. Example:\n{\n  "cosmetic_keys": [\n    "unlock_banner_champion_4",\n    "unlock_frame_champion_4",\n    "unlock_avatar_champion_4"\n  ]\n}`}
                              className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50 font-mono"
                            />
                          </div>

                          {previewItems.length > 0 && (
                            <div className="border border-[#1a1a1a] rounded-lg bg-[#0c0c0c] p-3 max-h-36 overflow-y-auto">
                              <p className="text-[10px] uppercase text-white/40 font-bold mb-2">Live Parser Preview (First 5):</p>
                              <div className="space-y-1.5 font-mono text-[10px]">
                                {previewItems.slice(0, 5).map((p, i) => (
                                  <div key={i} className="flex justify-between border-b border-white/5 pb-1">
                                    <span className="text-white font-bold truncate max-w-[300px]">{p.key}</span>
                                    <span className="text-[#d4af37] shrink-0 font-bold">{p.category}</span>
                                  </div>
                                ))}
                                {previewItems.length > 5 && <p className="text-[10px] text-white/20 italic">...and {previewItems.length - 5} more parsed records.</p>}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* --- PROFILE SET VIEW --- */}
                  {activeTab === 'sets' && (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Set Label (Unique identifier)</label>
                        <input 
                          type="text" 
                          required
                          value={setLabel}
                          onChange={(e) => setSetLabel(e.target.value)}
                          placeholder="e.g. VIP_Gold_Starter"
                          className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Description / Directives</label>
                        <input 
                          type="text" 
                          value={setDesc}
                          onChange={(e) => setSetDesc(e.target.value)}
                          placeholder="e.g. Starter set containing elite performance tune"
                          className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50"
                        />
                      </div>
                      
                      <div>
                        <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Upload Profile Data JSON File</label>
                        <div
                          onDragEnter={handleDrag}
                          onDragOver={handleDrag}
                          onDragLeave={handleDrag}
                          onDrop={handleDrop}
                          onClick={() => document.getElementById('json-file-upload')?.click()}
                          className={`border-2 border-dashed rounded-xl p-6 text-center transition-all cursor-pointer flex flex-col items-center justify-center space-y-2.5 ${
                            dragActive 
                              ? 'border-[#d4af37] bg-[#d4af37]/5' 
                              : fileName 
                                ? 'border-green-500/40 bg-green-950/5' 
                                : 'border-[#222] bg-[#0c0c0c] hover:border-[#d4af37]/40 hover:bg-[#111]'
                          }`}
                        >
                          <input 
                            id="json-file-upload"
                            type="file"
                            accept=".json"
                            className="hidden"
                            onChange={handleFileChange}
                          />
                          <div className={`p-3 rounded-xl border ${fileName ? 'bg-green-950/20 border-green-800/40 text-green-400' : 'bg-[#161616] border-[#222] text-[#d4af37]'}`}>
                            <Upload className="w-5 h-5 animate-pulse" />
                          </div>
                          
                          {fileName ? (
                            <div className="space-y-1">
                              <p className="text-xs font-bold text-white">Loaded: <span className="font-mono text-green-400">{fileName}</span></p>
                              <p className="text-[10px] text-white/40">Drop another file or click to replace</p>
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <p className="text-xs font-medium text-white">Drag & drop your profile data JSON here</p>
                              <p className="text-[10px] text-white/30">or click to browse from device (supports large files)</p>
                            </div>
                          )}
                        </div>
                        {fileName && (
                          <div className="flex justify-end mt-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setFileName(null);
                                setSetJsonText('');
                              }}
                              className="text-[10px] font-bold uppercase tracking-wider text-red-500 hover:text-red-400 transition-colors flex items-center gap-1.5"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Clear File
                            </button>
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Raw Set JSON Payload (Auto-populated from file)</label>
                        <textarea 
                          required
                          rows={6}
                          value={setJsonText}
                          onChange={(e) => setSetJsonText(e.target.value)}
                          placeholder={`{\n  "resources": {\n    "soft": { "amount": 9999999 }\n  }\n}`}
                          className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50 font-mono"
                        />
                      </div>
                    </div>
                  )}

                  {/* --- USERS VIEW --- */}
                  {activeTab === 'users' && (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Operator Email</label>
                        <input 
                          type="email" 
                          required
                          value={userEmail}
                          onChange={(e) => setUserEmail(e.target.value)}
                          placeholder="operator@carxcloud.com"
                          className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Access Secret (Password)</label>
                        <input 
                          type="password" 
                          required
                          value={userPassword}
                          onChange={(e) => setUserPassword(e.target.value)}
                          placeholder="••••••••••••"
                          className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Telegram Account ID (for direct alerts)</label>
                        <input 
                          type="text" 
                          value={userTelegram}
                          onChange={(e) => setUserTelegram(e.target.value)}
                          placeholder="e.g. @tele_handle"
                          className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50 font-mono"
                        />
                      </div>
                    </div>
                  )}

                  {/* --- BASE ACCOUNTS VIEW --- */}
                  {activeTab === 'base-accounts' && (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Base Account Name / Label (Displayed in Client Store)</label>
                        <input 
                          type="text" 
                          required
                          value={baseLabel}
                          onChange={(e) => setBaseLabel(e.target.value)}
                          placeholder="e.g. Max_Level_99_Base, Clean_Starter_Source"
                          className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">CarX Account Email</label>
                          <input 
                            type="email" 
                            required
                            value={baseEmail}
                            onChange={(e) => setBaseEmail(e.target.value)}
                            placeholder="source_account@example.com"
                            className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50 font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">CarX Account Password</label>
                          <input 
                            type="password" 
                            required
                            value={basePassword}
                            onChange={(e) => setBasePassword(e.target.value)}
                            placeholder="••••••••••••"
                            className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50 font-mono"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Store Description (Optional)</label>
                          <input 
                            type="text" 
                            value={baseDesc}
                            onChange={(e) => setBaseDesc(e.target.value)}
                            placeholder="e.g. Full garage + max level account ready to play"
                            className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Store Price (₱)</label>
                          <input 
                            type="number" 
                            min="0"
                            step="1"
                            value={basePrice}
                            onChange={(e) => setBasePrice(e.target.value)}
                            placeholder="150"
                            className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50 font-mono"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold flex items-center justify-between">
                          <span>Account Inventory Screenshots & Cover Photos (Optional)</span>
                          <span className="text-[9px] text-[#d4af37]">Multi-Select Screenshots or Paste URL</span>
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="file"
                            multiple
                            accept="image/png,image/jpeg,image/webp"
                            id="base-account-cover-upload"
                            className="hidden"
                            onChange={(e) => {
                              if (e.target.files && e.target.files.length > 0) {
                                handleBaseModalGalleryUpload(e.target.files);
                              }
                              e.target.value = '';
                            }}
                          />
                          <label
                            htmlFor="base-account-cover-upload"
                            className={`px-4 py-2.5 bg-[#d4af37]/10 hover:bg-[#d4af37]/20 border border-[#d4af37]/30 text-[#d4af37] font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer shrink-0 ${
                              uploadingModalFile ? 'opacity-50 pointer-events-none' : ''
                            }`}
                          >
                            {uploadingModalFile ? (
                              <Loader2 className="w-4 h-4 animate-spin text-[#d4af37]" />
                            ) : (
                              <Upload className="w-4 h-4 text-[#d4af37]" />
                            )}
                            <span>{uploadingModalFile ? 'Uploading...' : 'Upload Inventory Photos'}</span>
                          </label>
                          <input
                            type="text"
                            value={baseCoverUrl}
                            onChange={(e) => setBaseCoverUrl(e.target.value)}
                            placeholder="OR paste primary cover image URL..."
                            className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50 font-mono"
                          />
                        </div>
                        {(baseGalleryUrls.length > 0 || baseCoverUrl) && (
                          <div className="mt-3 p-3 border border-[#222] rounded-xl bg-[#0c0c0c] space-y-2">
                            <div className="flex items-center justify-between text-[10px] text-white/50">
                              <span>Uploaded Inventory Screenshots ({baseGalleryUrls.length || 1})</span>
                              <span>Click a thumbnail to set as primary cover</span>
                            </div>
                            <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                              {Array.from(new Set([...(baseCoverUrl ? [baseCoverUrl] : []), ...baseGalleryUrls])).map((imgUrl, idx) => (
                                <div
                                  key={`${imgUrl}-${idx}`}
                                  onClick={() => setBaseCoverUrl(imgUrl)}
                                  className={`relative group rounded-lg overflow-hidden border aspect-[16/10] cursor-pointer ${
                                    baseCoverUrl === imgUrl
                                      ? 'border-[#d4af37] ring-1 ring-[#d4af37]'
                                      : 'border-white/10'
                                  }`}
                                >
                                  <img
                                    src={imgUrl}
                                    alt={`Inventory ${idx + 1}`}
                                    className="w-full h-full object-cover"
                                    referrerPolicy="no-referrer"
                                  />
                                  {baseCoverUrl === imgUrl && (
                                    <span className="absolute top-1 left-1 px-1.5 py-0.5 bg-[#d4af37] text-black text-[8px] font-bold uppercase rounded">
                                      Cover
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setBaseGalleryUrls((prev) => prev.filter((u) => u !== imgUrl));
                                      if (baseCoverUrl === imgUrl) {
                                        const rem = baseGalleryUrls.filter((u) => u !== imgUrl);
                                        setBaseCoverUrl(rem[0] || '');
                                      }
                                    }}
                                    className="absolute top-1 right-1 w-4 h-4 rounded bg-black/80 text-white/80 hover:text-red-400 flex items-center justify-center text-[10px]"
                                  >
                                    ×
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* --- VEHICLES VIEW --- */}
                  {activeTab === 'vehicles' && (
                    <div className="space-y-4">
                      <div className="flex gap-3 bg-[#111] p-3 border border-yellow-900/20 rounded-lg text-xs text-white/60 items-start">
                        <AlertCircle className="w-5 h-5 text-[#d4af37]/80 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <p className="font-bold text-white">Vehicle Metadata & Thumbnails</p>
                          <p className="leading-relaxed">
                            Enter a <span className="text-white font-bold">Car Seed ID</span> (e.g. <code className="bg-black px-1 py-0.5 rounded text-[#d4af37]">1000</code>, <code className="bg-black px-1 py-0.5 rounded text-[#d4af37]">1002</code>) to target an exact car build, or pick directly from the source vault below.
                          </p>
                        </div>
                      </div>

                      {sourceVaultCars && (Array.isArray(sourceVaultCars) ? sourceVaultCars : []).length > 0 && (
                        <div>
                          <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">
                            Quick Select from Profile Vault ({selectedVaultLabel})
                          </label>
                          <select
                            onChange={(e) => {
                              const selectedKey = e.target.value;
                              if (!selectedKey) return;
                              const found = (Array.isArray(sourceVaultCars) ? sourceVaultCars : []).find(c => c.key === selectedKey);
                              if (found) {
                                setVDescId(found.key);
                                if (found.thumbnail) setVThumbUrl(found.thumbnail);
                              }
                            }}
                            className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50 font-mono cursor-pointer"
                          >
                            <option value="">-- Choose a car from profile set to auto-fill Seed ID --</option>
                            {(Array.isArray(sourceVaultCars) ? sourceVaultCars : []).map(car => (
                              <option key={car.key} value={car.key}>
                                SEED #{car.key} - {car.name} ({car.descId})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div>
                        <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold">Car Seed ID / Model ID</label>
                        <input 
                          type="text" 
                          required
                          value={vDescId}
                          onChange={(e) => setVDescId(e.target.value)}
                          placeholder="e.g. 1000, 1002, or skyliner32"
                          className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase tracking-widest text-white/40 mb-1.5 font-bold flex items-center justify-between">
                          <span>Thumbnail Image</span>
                          <span className="text-[9px] text-[#d4af37]">Upload File or Paste Supabase Link</span>
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input 
                            type="file" 
                            accept="image/*" 
                            id="modal-image-upload" 
                            className="hidden" 
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleModalFileUpload(file);
                              e.target.value = '';
                            }}
                          />
                          <label
                            htmlFor="modal-image-upload"
                            className={`px-4 py-2.5 bg-[#d4af37]/10 hover:bg-[#d4af37]/20 border border-[#d4af37]/30 text-[#d4af37] font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer shrink-0 ${
                              uploadingModalFile ? 'opacity-50 pointer-events-none' : ''
                            }`}
                          >
                            {uploadingModalFile ? (
                              <Loader2 className="w-4 h-4 animate-spin text-[#d4af37]" />
                            ) : (
                              <Upload className="w-4 h-4 text-[#d4af37]" />
                            )}
                            <span>{uploadingModalFile ? "Uploading..." : "Upload File to Supabase"}</span>
                          </label>

                          <input 
                            type="text" 
                            required
                            value={vThumbUrl}
                            onChange={(e) => setVThumbUrl(e.target.value)}
                            placeholder="OR paste image URL link..."
                            className="w-full px-3.5 py-2.5 bg-[#050505] border border-[#222] rounded-lg text-xs text-white outline-none focus:border-[#d4af37]/50 font-mono"
                          />
                        </div>
                      </div>

                      {vThumbUrl && (
                        <div className="mt-4 p-4 border border-[#222] rounded-xl bg-[#0c0c0c] flex flex-col items-center justify-center gap-2">
                          <span className="text-[9px] uppercase tracking-widest text-white/30 font-bold">Thumbnail Preview</span>
                          <img src={vThumbUrl} alt="Preview" className="max-h-32 rounded-lg object-contain border border-white/10" onError={(e) => (e.currentTarget.style.display = 'none')} referrerPolicy="no-referrer" />
                        </div>
                      )}
                    </div>
                  )}

                </div>

                {/* Footer */}
                <div className="px-6 py-4 border-t border-[#1a1a1a] bg-[#0d0d0d] flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2.5 border border-[#222] hover:bg-[#111] hover:text-white rounded-lg text-xs font-bold transition-all uppercase tracking-wider"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2.5 bg-[#d4af37] hover:bg-[#c4a030] text-black disabled:opacity-50 rounded-lg text-xs font-extrabold shadow-lg shadow-[#d4af37]/5 transition-all active:scale-95 flex items-center gap-2 uppercase tracking-wider"
                  >
                    {saving && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    {saving ? 'Syncing Vault...' : 'Commit Record'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}

        {/* Delete Confirmation Modal */}
        {isDeleteModalOpen && deleteTargetItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsDeleteModalOpen(false)}
              className="fixed inset-0 bg-black/85 backdrop-blur-md" 
            />

            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              transition={{ type: 'spring', duration: 0.4 }}
              className="relative w-full max-w-md bg-[#0a0a0a] border border-red-950 rounded-xl overflow-hidden shadow-2xl z-10 text-[#e0e0e0] font-sans"
            >
              {/* Header */}
              <div className="px-6 py-5 border-b border-[#1a1a1a] flex items-center gap-3 bg-red-950/10">
                <div className="w-10 h-10 rounded-full bg-red-950/30 border border-red-800/40 flex items-center justify-center shrink-0">
                  <Trash2 className="text-red-500 w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-serif italic text-lg text-white">Confirm Destruction</h3>
                  <p className="text-[10px] text-white/40 uppercase tracking-wider">Irreversible Database Action</p>
                </div>
              </div>

              {/* Body */}
              <div className="p-6 space-y-4">
                {deleteError && (
                  <div className="p-3 bg-red-950/30 border border-red-800/50 text-red-400 rounded-lg text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                    <span>{deleteError}</span>
                  </div>
                )}

                <div className="text-xs text-white/70 leading-relaxed">
                  Are you absolutely sure you want to delete this record? This will purge all associated keys, tokens, and data from the cloud sync vaults.
                </div>

                <div className="bg-[#050505] border border-[#1a1a1a] rounded-lg p-3 font-mono text-[10px] space-y-1">
                  <p className="text-white/30 uppercase tracking-wider text-[8px] font-bold mb-1">Target Description</p>
                  {activeTab === 'users' && (
                    <p className="text-white truncate font-bold"><span className="text-white/40">User:</span> {deleteTargetItem.email}</p>
                  )}
                  {activeTab === 'sets' && (
                    <p className="text-white truncate font-bold"><span className="text-white/40">Label:</span> {deleteTargetItem.label}</p>
                  )}
                  {activeTab === 'cosmetics' && (
                    <p className="text-white truncate font-bold"><span className="text-white/40">Key:</span> {deleteTargetItem.key}</p>
                  )}
                  {activeTab === 'vehicles' && (
                    <p className="text-white truncate font-bold"><span className="text-white/40">Vehicle ID:</span> {deleteTargetItem.desc_id}</p>
                  )}
                  <p className="text-white/30 truncate"><span className="text-white/40">Created:</span> {new Date(deleteTargetItem.created_at).toLocaleString()}</p>
                </div>
              </div>

              {/* Footer */}
              <div className="px-6 py-4 border-t border-[#1a1a1a] bg-[#0d0d0d] flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsDeleteModalOpen(false)}
                  className="px-4 py-2.5 border border-[#222] hover:bg-[#111] hover:text-white rounded-lg text-xs font-bold transition-all uppercase tracking-wider"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmDelete}
                  disabled={deleting}
                  className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white disabled:opacity-50 rounded-lg text-xs font-extrabold shadow-lg shadow-red-900/10 transition-all active:scale-95 flex items-center gap-2 uppercase tracking-wider"
                >
                  {deleting && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  {deleting ? 'Purging...' : 'Delete Record'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
