import Account from './components/Account';
import Backup from './components/Backup';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { PlannerProvider, usePlannerState, usePlannerUi } from './context/PlannerContext';
import { ThemeProvider } from './context/ThemeContext';
import { FeedbackProvider } from './context/FeedbackContext';
import { PwaInstallProvider } from './context/PwaInstallContext';
import InstallPrompt from './components/InstallPrompt';
import Header from './components/Header';
import Dashboard from './components/Dashboard';
import ExpenseTracker from './components/ExpenseTracker';
import BottomNav from './components/BottomNav';
import { X } from 'lucide-react';
import { AnimatePresence, LazyMotion, domAnimation, m } from 'framer-motion';

const Reports = lazy(() => import('./components/Reports'));

const PlannerLayout = ({ account, userId }) => {
  const { selectedMonth, blocked } = usePlannerState();
  const { activeTab, expenseToPrefill, setExpenseToPrefill } = usePlannerUi();
  const [showExpensePanel, setShowExpensePanel] = useState(false);
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768);
  const panelOpen = showExpensePanel || Boolean(expenseToPrefill);
  const lastFocusRef = useRef(null);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (!panelOpen) return undefined;
    lastFocusRef.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
      const prev = lastFocusRef.current;
      lastFocusRef.current = null;
      if (prev && typeof prev.focus === 'function' && prev.isConnected) {
        prev.focus();
      }
    };
  }, [panelOpen]);

  const closePanel = () => {
    setShowExpensePanel(false);
    setExpenseToPrefill(null);
  };

  useEffect(() => {
    const closeMenus = event => {
      document.querySelectorAll('.tool-menu[open]').forEach(menu=>{
        if (event.key === 'Escape' || !menu.contains(event.target)) menu.open=false
      })
    }
    const key = event => {
      if (event.key === 'Escape') {
        closeMenus(event)
        setShowExpensePanel(false)
        setExpenseToPrefill(null)
      }
    }
    document.addEventListener('click',closeMenus)
    document.addEventListener('keydown',key)
    return ()=>{
      document.removeEventListener('click',closeMenus)
      document.removeEventListener('keydown',key)
    }
  },[setExpenseToPrefill])

  useEffect(()=>{window.scrollTo(0,0)},[activeTab])

  const panelVariants = {
    hidden: isMobile ? { y: '100%', opacity: 0.8 } : { x: '100%', opacity: 0.8 },
    visible: isMobile ? { y: 0, opacity: 1 } : { x: 0, opacity: 1 },
    exit: isMobile ? { y: '100%', opacity: 0 } : { x: '100%', opacity: 0 },
  };

  return (
    <div className="shell">
      <Header account={account} userId={userId} onOpenNewExpense={() => setShowExpensePanel(true)} />
      <div className="wrap pb-28 md:pb-10">
        <main className="w-full">
          {blocked
            ? <p role="alert">No se pudieron leer los datos. Se bloqueó la edición para proteger el original. Revisá el almacenamiento o restaurá una copia.</p>
            : activeTab === 'reports'
              ? <Suspense fallback={<p className="panel">Cargando informes…</p>}><Reports key={selectedMonth} userId={userId} /></Suspense>
              : <Dashboard onOpenNewExpense={() => setShowExpensePanel(true)} key={selectedMonth} activeSection={activeTab} />}
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <BottomNav onOpenNewExpense={() => setShowExpensePanel(true)} />

        {/* Expense Panel: Responsive Bottom Sheet (Mobile) / Side Drawer (Desktop) */}
        <AnimatePresence>
          {panelOpen && (
            <>
              {/* Backdrop */}
              <m.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 transition-opacity"
                onClick={closePanel}
              />
              {/* Panel */}
              <m.div
                role="dialog" aria-modal="true" aria-label="Movimientos"
                variants={panelVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                transition={{ type: 'spring', damping: 28, stiffness: 320 }}
                className={`fixed z-50 bg-slate-50 dark:bg-slate-900 shadow-2xl overflow-y-auto overscroll-contain transition-colors ${
                  isMobile
                    ? 'inset-x-0 bottom-0 max-h-[88vh] rounded-t-3xl border-t border-slate-200 dark:border-slate-800 safe-bottom-nav'
                    : 'top-0 right-0 h-full w-full max-w-lg border-l border-slate-200 dark:border-slate-800'
                }`}
              >
                {/* Drag Handle Indicator on Mobile */}
                {isMobile && (
                  <div className="pt-3 pb-1 flex justify-center sticky top-0 bg-slate-50 dark:bg-slate-900 z-10 transition-colors">
                    <div className="w-12 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full" />
                  </div>
                )}

                <div className="p-4 sm:p-6">
                  <div className="flex items-center justify-between mb-4 sm:mb-6">
                    <h2 className="text-xl sm:text-2xl font-bold font-hand text-slate-700 dark:text-slate-100">
                      Movimientos
                    </h2>
                    <button
                      onClick={closePanel}
                      className="touch-target rounded-full text-slate-400 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      aria-label="Cerrar panel"
                    >
                      <X size={20} />
                    </button>
                  </div>
                  {blocked ? <p>Edición bloqueada</p> : <ExpenseTracker key={expenseToPrefill?.id || selectedMonth} userId={userId} onClose={closePanel} />}
                </div>
              </m.div>
            </>
          )}
        </AnimatePresence>

        <footer className="mt-10 py-4 text-center text-slate-400 dark:text-slate-500 font-hand text-xs sm:text-sm">
          <Backup />
          <p>PresupuestApp • {new Date().getFullYear()}</p>
        </footer>
      </div>
    </div>
  );
};

function App() {
  return (
    <ThemeProvider>
      <FeedbackProvider>
        <PwaInstallProvider>
          <LazyMotion features={domAnimation} strict>
            <Account>{(db, key, account, author, userId) => (
              <PlannerProvider db={db} key={key} author={author}>
                <PlannerLayout account={account} userId={userId} />
              </PlannerProvider>
            )}</Account>
            <InstallPrompt />
          </LazyMotion>
        </PwaInstallProvider>
      </FeedbackProvider>
    </ThemeProvider>
  );
}

export default App;
