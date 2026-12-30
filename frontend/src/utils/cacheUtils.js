export const getTenantSlug = () => localStorage.getItem('tenantSlug') || 'default';

export const loadTabCache = (key, fallback = null) => {
  try {
    const raw = localStorage.getItem(`${key}_${getTenantSlug()}`);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

export const saveTabCache = (key, data) => {
  try {
    localStorage.setItem(`${key}_${getTenantSlug()}`, JSON.stringify(data));
  } catch {
    // Bỏ qua nếu bộ nhớ trình duyệt đầy
  }
};
