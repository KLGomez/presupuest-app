import { motion } from 'framer-motion';

const NoteCard = ({ children, className = '', rotate = 0, color = 'white', type = 'pinned', delay = 0 }) => {

    const getBackground = () => {
        switch (color) {
            case 'yellow':
                return 'bg-yellow-50/90 dark:bg-amber-950/40 border-amber-200/80 dark:border-amber-700/60 text-slate-800 dark:text-amber-50';
            case 'blue':
                return 'bg-blue-50/90 dark:bg-blue-950/40 border-blue-200/80 dark:border-blue-700/60 text-slate-800 dark:text-blue-50';
            case 'green':
                return 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-200/80 dark:border-emerald-700/60 text-slate-800 dark:text-emerald-50';
            case 'pink':
                return 'bg-rose-50/90 dark:bg-rose-950/40 border-rose-200/80 dark:border-rose-700/60 text-slate-800 dark:text-rose-50';
            case 'cream':
                return 'bg-[#fbfaf5] dark:bg-slate-900/90 border-neutral-200/70 dark:border-slate-800 text-slate-800 dark:text-slate-100';
            default:
                return 'bg-white dark:bg-slate-900/90 border-neutral-200/70 dark:border-slate-800 text-slate-800 dark:text-slate-100';
        }
    };

    return (
        <motion.div
            initial={{ opacity: 0, y: -50, rotate: 0 }}
            animate={{ opacity: 1, y: 0, rotate: rotate }}
            transition={{
                type: "spring",
                stiffness: 200,
                damping: 15,
                delay: delay
            }}
            className={`relative p-5 sm:p-6 lg:p-7 border ${getBackground()} paper-shadow rounded-2xl shadow-md dark:shadow-md dark:shadow-black/50 transition-all ${className}`}
        >
            {/* Visual Fastener */}
            {type === 'pinned' && (
                <div className="absolute top-[-12px] left-1/2 -translate-x-1/2 z-10 filter drop-shadow-sm">
                    {/* CSS Pin */}
                    <div className="w-4 h-4 rounded-full bg-red-500 border-2 border-red-700 shadow-inner"></div>
                    <div className="w-0.5 h-3 bg-slate-400 dark:bg-slate-600 mx-auto -mt-1"></div>
                </div>
            )}

            {type === 'taped' && (
                <div className="tape-top"></div>
            )}

            {children}
        </motion.div>
    );
};

export default NoteCard;
