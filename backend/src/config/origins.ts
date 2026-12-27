export function allowedBrowserOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  const configured = [
    process.env.CLIENT_URL,
    ...(process.env.CORS_ALLOWED_ORIGINS || '').split(','),
  ];
  if (process.env.NODE_ENV !== 'production')
    configured.push('http://localhost:5173', 'http://127.0.0.1:5173');
  return configured.some((value) => {
    try {
      return (
        origin !== 'null' && !!value && new URL(value.trim()).origin === origin
      );
    } catch {
      return false;
    }
  });
}
