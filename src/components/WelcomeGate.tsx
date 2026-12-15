import { useState } from 'react';
import { ArrowRight, Compass } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { useStore } from '../context/StoreContext';

export function WelcomeGate() {
  const { signInWithGoogle, enterDemoMode, authError } = useStore();
  const [signingIn, setSigningIn] = useState(false);

  const handleGoogle = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch {
      // handled in context
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#231426] flex flex-col justify-between px-5 py-8 sm:px-8">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <BrandMark className="w-9 h-9 shrink-0" />
          <span className="font-display text-xl font-bold tracking-tight whitespace-nowrap">Thrift Pilot</span>
        </div>
        <button
          type="button"
          onClick={enterDemoMode}
          className="min-h-[44px] px-4 py-2 text-sm font-medium text-[#231426] border border-[#E5DDD2] bg-white rounded-xl hover:bg-[#F3EDE3] transition-colors whitespace-nowrap shrink-0"
        >
          Try Demo Mode
        </button>
      </header>

      <main className="max-w-5xl w-full mx-auto py-10 sm:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <p className="text-sm font-medium text-[#C84B17] tracking-tight">
            For thrift-store finds, garage sales, and estate pickups
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold leading-[1.08] tracking-tight text-[#231426]">
            Price the find, prep three listings, know what you made.
          </h1>
          <p className="text-base sm:text-lg text-[#645269] max-w-xl leading-relaxed">
            Snap photos in the aisle to identify the model, check real comps, calculate your max buy price, draft copy for Facebook, eBay, Craigslist, and OfferUp, and log realized net profit after fees and shipping.
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleGoogle}
              disabled={signingIn}
              className="min-h-[52px] px-6 py-3 rounded-xl bg-[#4F52FF] hover:bg-[#3B3EE6] disabled:opacity-60 text-white font-semibold text-base flex items-center justify-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{signingIn ? 'Signing in…' : 'Sign in with Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={enterDemoMode}
              className="min-h-[52px] px-5 py-3 rounded-xl bg-white hover:bg-[#F3EDE3] border border-[#E5DDD2] text-[#231426] font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Compass className="w-4 h-4 text-[#C84B17]" />
              <span>Explore Demo Mode</span>
            </button>
          </div>

          {authError && (
            <p className="text-sm text-[#B42318] bg-white border border-[#F3C5C0] rounded-xl px-4 py-3">
              {authError}
            </p>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-[#E5DDD2] rounded-2xl p-6 sm:p-7 space-y-5">
          <h2 className="font-display text-lg font-bold text-[#231426]">Four questions, answered fast</h2>
          <ol className="space-y-4 text-sm">
            <li className="flex gap-3.5 items-start pb-4 border-b border-[#E5DDD2]">
              <span className="tabular-money text-xs font-semibold text-[#C84B17] pt-0.5">01</span>
              <div>
                <p className="font-semibold text-[#231426]">What is this?</p>
                <p className="text-[#645269] mt-0.5">Upload front, label, and flaw photos. Confirm brand, model, and condition or disambiguate close lookalikes.</p>
              </div>
            </li>
            <li className="flex gap-3.5 items-start pb-4 border-b border-[#E5DDD2]">
              <span className="tabular-money text-xs font-semibold text-[#C84B17] pt-0.5">02</span>
              <div>
                <p className="font-semibold text-[#231426]">Is it worth buying at this price?</p>
                <p className="text-[#645269] mt-0.5">Separates verified sold prices from active asking prices and computes your conservative Max I’d Pay.</p>
              </div>
            </li>
            <li className="flex gap-3.5 items-start pb-4 border-b border-[#E5DDD2]">
              <span className="tabular-money text-xs font-semibold text-[#C84B17] pt-0.5">03</span>
              <div>
                <p className="font-semibold text-[#231426]">What should I list it for, and what should it say?</p>
                <p className="text-[#645269] mt-0.5">One stable item record with tailored copy for Facebook Marketplace, eBay, Craigslist, and OfferUp.</p>
              </div>
            </li>
            <li className="flex gap-3.5 items-start">
              <span className="tabular-money text-xs font-semibold text-[#C84B17] pt-0.5">04</span>
              <div>
                <p className="font-semibold text-[#231426]">What did I actually make after expenses?</p>
                <p className="text-[#645269] mt-0.5">Integer-cent sale ledger deducts stock atomically and tracks realized net profit separately from estimates.</p>
              </div>
            </li>
          </ol>
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto pt-6 border-t border-[#E5DDD2] flex flex-wrap items-center justify-between gap-2 text-xs text-[#645269]">
        <span>Your inventory and photos stay private to your signed-in account.</span>
        <span>Demo Mode uses sample finds and never writes to your account.</span>
      </footer>
    </div>
  );
}
