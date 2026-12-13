export const DUTIES = {
  kitchen: { emoji: '🍳', label: 'Kitchen (daily)', short: 'Kitchen' },
  hall: { emoji: '🛋️', label: 'Hall (daily)', short: 'Hall' },
  veg: { emoji: '🥦', label: 'Vegetables', short: 'Veg' },
  bathroom: { emoji: '🚿', label: 'Bathroom', short: 'Bathroom' },
  dustbin: { emoji: '🗑️', label: 'Dustbin', short: 'Dustbin' },
  mop: { emoji: '🧽', label: 'Sunday deep clean (kitchen + hall mop)', short: 'Sunday mop' },
  dmart: { emoji: '🛒', label: 'DMart shopping', short: 'DMart' },
};

export const DUTY_ORDER = ['kitchen', 'hall', 'veg', 'bathroom', 'dustbin', 'mop', 'dmart'];

/** Duties done every day of the week (they get the evening daily reminder). */
export const DAILY_DUTIES = ['kitchen', 'hall'];

const ALIASES = {
  kitchen: ['kitchen', 'kit'],
  hall: ['hall', 'living'],
  veg: ['veg', 'vegs', 'vegetable', 'vegetables', 'veggies', 'sabzi', 'sabji', 'bhaji'],
  bathroom: ['bathroom', 'bath', 'washroom', 'toilet', 'restroom'],
  dustbin: ['dustbin', 'dust', 'bin', 'garbage', 'trash', 'kachra', 'kachara'],
  mop: ['mop', 'mopping', 'sunday', 'deep', 'deepclean', 'pocha'],
  dmart: ['dmart', 'd-mart', 'shopping', 'grocery', 'groceries'],
};

export function resolveDuty(token) {
  if (!token) return null;
  const t = token.toLowerCase();
  for (const [duty, list] of Object.entries(ALIASES)) if (list.includes(t)) return duty;
  return null;
}

export const isMonthly = (duty) => duty === 'dmart';
