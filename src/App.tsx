import { useState } from 'react';
import { MotionConfig } from 'motion/react';
import {
  Camera,
  Home,
  LogOut,
  Package,
  Receipt,
  Tag,
} from 'lucide-react';
import { StoreProvider, useStore } from './context/StoreContext';
import { AppErrorBoundary, BrandMark } from './components/BrandMark';
import { WelcomeGate } from './components/WelcomeGate';
import { HomeView } from './components/HomeView';
import { HowMuchView } from './components/HowMuchView';
import { ListItView } from './components/ListItView';
import { InventoryView } from './components/InventoryView';
import { SalesView } from './components/SalesView';
import { RecordSaleModal } from './components/RecordSaleModal';
import { CsvImportModal } from './components/CsvImportModal';
import type { InventoryItem, MarketplaceKey } from './types/models';

type AppTab = 'home' | 'inventory' | 'listings' | 'sales' | 'how_much';

function ThriftPilotShell() {
  const {
    user,
    authReady,
    isDemoMode,
    signInWithGoogle,
    signOutUser,
    exitDemoMode,
  } = useStore();

  const [tab, setTab] = useState<AppTab>('home');
  const [researchItemId, setResearchItemId] = useState<string | null>(null);
  const [manualStart, setManualStart] = useState(false);
  const [selectedListingItemId, setSelectedListingItemId] = useState<string | null>(null);
  const [saleModalState, setSaleModalState] = useState<{
    open: boolean;
    item: InventoryItem | null;
    preferredMarketplace?: MarketplaceKey;
  }>({ open: false, item: null });
  const [csvImportOpen, setCsvImportOpen] = useState(false);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-[#645269]">
          <BrandMark className="w-8 h-8" />
          <span className="font-display font-semibold text-base text-[#231426]">Loading Thrift Pilot…</span>
        </div>
      </div>
    );
  }

  if (!user && !isDemoMode) {
    return <WelcomeGate />;
  }

  const openHowMuch = (existingItemId?: string, manual = false) => {
    setResearchItemId(existingItemId ?? null);
    setManualStart(manual);
    setTab('how_much');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const openListIt = (item: InventoryItem) => {
    setSelectedListingItemId(item.id);
    setTab('listings');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const openRecordSale = (item: InventoryItem | null = null, preferredMarketplace?: MarketplaceKey) => {
    setSaleModalState({ open: true, item, preferredMarketplace });
  };

  const navItems: Array<{ id: Exclude<AppTab, 'how_much'>; label: string; icon: typeof Home }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'inventory', label: 'Inventory', icon: Package },
    { id: 'listings', label: 'Listings', icon: Tag },
    { id: 'sales', label: 'Sales', icon: Receipt },
  ];

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#231426] flex flex-col">
      {/* Top Bar: Clean 3-zone contract on desktop, compact 52px header on mobile */}
      <header className="sticky top-0 z-40 h-14 md:h-16 bg-[#FAF7F2]/92 backdrop-blur-md border-b border-[#E5DDD2]">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-6">
          {/* Zone 1: Brand mark + title */}
          <button
            type="button"
            onClick={() => setTab('home')}
            className="flex items-center gap-2.5 shrink-0 cursor-pointer"
          >
            <BrandMark className="w-8 h-8 shrink-0" />
            <span className="font-display text-lg font-bold tracking-tight text-[#231426] whitespace-nowrap">
              Thrift Pilot
            </span>
          </button>

          {/* Zone 2: Desktop single-line nav links */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7 text-sm font-medium">
            {navItems.map((nav) => {
              const active = tab === nav.id;
              return (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => setTab(nav.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    active
                      ? 'text-[#231426] border-[#4F52FF] font-semibold'
                      : 'text-[#645269] border-transparent hover:text-[#231426]'
                  }`}
                >
                  {nav.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary action + compact account sign-out */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => openHowMuch()}
              className="hidden md:inline-flex min-h-[40px] px-4 rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] text-white text-xs font-semibold items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>How much?</span>
            </button>

            {isDemoMode ? (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="min-h-[38px] px-3 rounded-xl bg-[#231426] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign in
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signOutUser()}
                title={`Signed in as ${user?.email || 'Seller'} — Sign out`}
                aria-label="Sign out"
                className="min-h-[38px] px-3 rounded-xl border border-[#E5DDD2] bg-white hover:bg-[#F3EDE3] text-xs font-medium text-[#645269] hover:text-[#231426] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="hidden sm:inline max-w-[120px] truncate">
                  {user?.displayName?.split(' ')[0] || 'Account'}
                </span>
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Explicit Demo Mode notice bar (non-sticky so mobile sticky cap stays low) */}
      {isDemoMode && (
        <div className="bg-[#231426] text-[#FAF7F2] px-4 py-2 text-xs">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>
              Demo Mode — sample finds only. Sign in with Google to save your own inventory, private photos, and live AI research.
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="font-semibold text-[#C5C6FF] hover:underline cursor-pointer whitespace-nowrap"
              >
                Sign in with Google
              </button>
              <button
                type="button"
                onClick={exitDemoMode}
                className="text-[#FAF7F2]/75 hover:text-white cursor-pointer whitespace-nowrap"
              >
                Exit demo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24 md:py-8">
        {tab === 'home' && (
          <HomeView
            onStartHowMuch={(id) => openHowMuch(id, false)}
            onAddManual={() => openHowMuch(undefined, true)}
            onOpenListIt={openListIt}
            onOpenRecordSale={(item) => openRecordSale(item)}
            onNavigateTab={(t) => setTab(t)}
          />
        )}

        {tab === 'how_much' && (
          <HowMuchView
            itemId={researchItemId}
            manualStart={manualStart}
            onBack={() => setTab('home')}
            onOpenListIt={openListIt}
          />
        )}

        {tab === 'inventory' && (
          <InventoryView
            onOpenResearch={(id) => openHowMuch(id, false)}
            onAddManual={() => openHowMuch(undefined, true)}
            onOpenListIt={openListIt}
            onOpenRecordSale={(item) => openRecordSale(item)}
            onOpenCsvImport={() => setCsvImportOpen(true)}
          />
        )}

        {tab === 'listings' && (
          <ListItView
            selectedItemId={selectedListingItemId}
            onSelectItemId={(id) => setSelectedListingItemId(id)}
            onOpenResearch={(id) => openHowMuch(id, false)}
            onOpenRecordSale={(item, mp) => openRecordSale(item, mp)}
          />
        )}

        {tab === 'sales' && (
          <SalesView onOpenRecordSale={() => openRecordSale(null)} />
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (Home, Inventory, Listings, Sales) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E5DDD2] pb-safe"
      >
        <div className="grid grid-cols-4 h-16">
          {navItems.map((nav) => {
            const Icon = nav.icon;
            const active = tab === nav.id || (tab === 'how_much' && nav.id === 'home');
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => setTab(nav.id)}
                className={`flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors cursor-pointer ${
                  active ? 'text-[#4F52FF]' : 'text-[#645269]'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 1.9} />
                <span className={`text-[11px] leading-none ${active ? 'font-bold' : 'font-medium'}`}>
                  {nav.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      {saleModalState.open && (
        <RecordSaleModal
          initialItem={saleModalState.item}
          preferredMarketplace={saleModalState.preferredMarketplace}
          onClose={() => setSaleModalState({ open: false, item: null })}
        />
      )}

      {csvImportOpen && <CsvImportModal onClose={() => setCsvImportOpen(false)} />}
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <MotionConfig reducedMotion="user">
        <StoreProvider>
          <ThriftPilotShell />
        </StoreProvider>
      </MotionConfig>
    </AppErrorBoundary>
  );
}
