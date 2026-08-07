const cache = new Map();

export async function fetchJson(url) {
  const cached = cache.get(url);
  if (cached) return cached;

  const promise = fetch(url, {
    headers: { Accept: 'application/json' },
  }).then(async (response) => {
    if (!response.ok) {
      throw new Error(`Failed to load ${url}: ${response.status}`);
    }
    return response.json();
  });

  cache.set(url, promise);
  return promise;
}
