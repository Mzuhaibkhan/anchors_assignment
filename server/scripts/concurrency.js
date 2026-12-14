const [, , apiBaseArg, email, password, turfId, date, startTime, countArg] =
  process.argv;

if (!apiBaseArg || !email || !password || !turfId || !date || !startTime) {
  console.error(
    'Usage: npm run concurrency -- <apiBase> <email> <password> <turfId> <date> <startTime> [N=20]',
  );
  process.exit(1);
}

const apiBase = apiBaseArg.replace(/\/+$/, '');
const count = Number.parseInt(countArg || '20', 10);

async function run() {
  const loginRes = await fetch(`${apiBase}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  if (!loginRes.ok) {
    const body = await loginRes.text();
    console.error(`Login failed (${loginRes.status}): ${body}`);
    process.exit(1);
  }

  const { token } = await loginRes.json();

  const requests = Array.from({ length: count }, async () => {
    const started = performance.now();
    const res = await fetch(`${apiBase}/api/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ turfId, date, startTime }),
    });
    const elapsedMs = Math.round(performance.now() - started);
    const body = await res.json().catch(() => null);
    return { status: res.status, elapsedMs, code: body?.error?.code };
  });

  const results = await Promise.all(requests);
  const statusCounts = {};
  let totalMs = 0;
  let minMs = Infinity;
  let maxMs = 0;

  for (const r of results) {
    statusCounts[r.status] = (statusCounts[r.status] || 0) + 1;
    totalMs += r.elapsedMs;
    if (r.elapsedMs < minMs) minMs = r.elapsedMs;
    if (r.elapsedMs > maxMs) maxMs = r.elapsedMs;
  }

  console.log(`Concurrency test (${count} parallel POST /api/bookings):`);
  console.log('  Status counts:', statusCounts);
  console.log(
    `  Latency ms: min=${minMs}, avg=${Math.round(totalMs / count)}, max=${maxMs}`,
  );

  const winners = statusCounts[201] || 0;
  const conflicts = statusCounts[409] || 0;
  if (winners !== 1 || conflicts !== count - 1) {
    console.error(
      `FAIL: expected 1x 201 and ${count - 1}x 409, got ${winners}x 201 and ${conflicts}x 409`,
    );
    process.exit(1);
  }

  console.log('PASS: Exactly 1 booking created and all others rejected with 409.');
}

run().catch((err) => {
  console.error('Concurrency script error:', err);
  process.exit(1);
});
