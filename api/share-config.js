function isPublicKey(key) {
  if (key.startsWith('sb_secret_')) return false;
  if (key.startsWith('sb_publishable_')) return true;

  const payload = key.split('.')[1];
  if (!payload) return false;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64').toString('utf8'));
    return claims.role === 'anon';
  } catch {
    return false;
  }
}

module.exports = (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return response.status(405).json({error: 'Method not allowed.'});
  }

  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey || !isPublicKey(anonKey)) {
    return response.status(503).json({error: 'Meeting service is not configured with a public Supabase key.'});
  }
  try {
    if (new URL(url).protocol !== 'https:') throw Error('Invalid URL');
  } catch {
    return response.status(503).json({error: 'Meeting service has an invalid Supabase URL.'});
  }

  return response.status(200).json({url, anonKey});
};
