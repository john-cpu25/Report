import { isSameUser } from './userUtils';

export const toFilterArray = (val) => {
  if (!val) return [];
  if (Array.isArray(val)) return val.map(v => String(v).trim()).filter(Boolean);
  const str = String(val).trim();
  return str ? [str] : [];
};

export const matchesValueInFilter = (candidate, filterVal) => {
  const list = toFilterArray(filterVal);
  if (list.length === 0) return true;
  const norm = (candidate || '').toString().trim().toLowerCase();
  return list.some(item => item.toLowerCase() === norm);
};

export const matchesUserInFilter = (candidate, filterVal) => {
  const list = toFilterArray(filterVal);
  if (list.length === 0) return true;
  return list.some(item => isSameUser(candidate, item));
};
