export const DUTIES = {
  kitchen: { emoji: '🍳', label: 'Kitchen', short: 'Kitchen', daily: true },
  hall: { emoji: '🛋️', label: 'Hall', short: 'Hall', daily: true },
  dustbin: { emoji: '🗑️', label: 'Dustbin', short: 'Dustbin' },
  bathroom: { emoji: '🚿', label: 'Bathroom', short: 'Bathroom' },
  veg: { emoji: '🥦', label: 'Vegetables', short: 'Veg' },
  kmop: { emoji: '🧽', label: 'Kitchen mop (Sunday)', short: 'Kitchen mop', sunday: true },
  hmop: { emoji: '🧹', label: 'Hall mop (Sunday)', short: 'Hall mop', sunday: true },
  dmart: { emoji: '🛒', label: 'DMart shopping', short: 'DMart' },
};

export const DUTY_ORDER = ['dustbin', 'bathroom', 'veg', 'kmop', 'hmop', 'kitchen', 'hall', 'dmart'];
export const DAILY_DUTIES = ['kitchen', 'hall'];
export const MOP_DUTIES = ['kmop', 'hmop'];

const ALIASES = {
  kitchen: ['kitchen', 'kit'],
  hall: ['hall', 'living'],
  veg: ['veg', 'vegs', 'vegetable', 'vegetables', 'veggies', 'sabzi', 'sabji', 'bhaji'],
  bathroom: ['bathroom', 'bath', 'washroom', 'toilet', 'restroom'],
  dustbin: ['dustbin', 'dust', 'bin', 'garbage', 'trash', 'kachra', 'kachara'],
  kmop: ['kmop', 'kitchenmop'],
  hmop: ['hmop', 'hallmop'],
  mop: ['mop', 'mopping', 'pocha', 'sunday'], // either mop, whichever is yours
  dmart: ['dmart', 'd-mart', 'shopping', 'grocery', 'groceries'],
};

export function resolveDuty(token) {
  if (!token) return null;
  const t = token.toLowerCase();
  for (const [duty, list] of Object.entries(ALIASES)) if (list.includes(t)) return duty;
  return null;
}

/** Does a slot's duty match what the user typed? ('mop' matches both mops.) */
export function dutyMatches(slotDuty, wanted) {
  if (!wanted) return true;
  if (wanted === 'mop') return MOP_DUTIES.includes(slotDuty);
  return slotDuty === wanted;
}

export const isMonthly = (duty) => duty === 'dmart';
