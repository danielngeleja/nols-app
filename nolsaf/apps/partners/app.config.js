module.exports = ({ config }) => {
  const projectId = process.env.EXPO_PUBLIC_PARTNERS_EAS_PROJECT_ID?.trim();
  const googleServicesFile = process.env.PARTNERS_GOOGLE_SERVICES_FILE?.trim();
  return { ...config, extra: { ...config.extra, ...(projectId ? { eas: { ...config.extra?.eas, projectId } } : {}) }, android: { ...config.android, ...(googleServicesFile ? { googleServicesFile } : {}) } };
};
