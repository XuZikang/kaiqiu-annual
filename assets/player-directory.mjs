const playerUid = (value) => /^[1-9]\d{0,11}$/u.test(String(value ?? ''));
const clean = (value) => String(value ?? '').trim();

export function playerLabel(name, uid) {
  return clean(name) || (playerUid(uid) ? `UID ${uid}` : '姓名未核实');
}

export function createPlayerDirectory(search, signal) {
  // Names are learned only after the public directory confirms an exact UID.
  // Do not ship a static name table: it becomes stale and leaks one user's
  // identity into an otherwise anonymous lookup.
  const uidNames = new Map();
  const aliasNames = new Map();
  const requests = new Map();
  const queue = [];
  let running = 0;

  function dispatch() {
    while (queue.length && running < 3 && !signal.aborted) {
      const { query, resolve } = queue.shift();
      running++;
      Promise.resolve().then(() => search(query))
        .then((response) => resolve(Array.isArray(response?.data) ? response.data : []), () => resolve([]))
        .finally(() => { running--; dispatch(); });
    }
  }

  signal.addEventListener('abort', () => {
    for (const { resolve } of queue.splice(0)) resolve([]);
  }, { once: true });

  function request(query, refresh) {
    if (signal.aborted) return Promise.resolve([]);
    if (!requests.has(query) || (refresh && requests.get(query).settled)) {
      const entry = { settled: false };
      entry.promise = new Promise((resolve) => queue.push({ query, resolve })).then((rows) => {
        entry.settled = true;
        return rows;
      });
      requests.set(query, entry);
      dispatch();
    }
    return requests.get(query).promise;
  }

  function remember(uid, name) {
    const realname = clean(name);
    if (playerUid(uid) && realname) uidNames.set(String(uid), realname);
  }

  function known(alias, uid) {
    if (playerUid(uid)) return uidNames.get(String(uid));
    return aliasNames.get(clean(alias));
  }

  async function lookup(alias, uid, { refresh = false } = {}) {
    const key = clean(alias);
    const wantedUid = playerUid(uid) ? String(uid) : '';
    if (!wantedUid && (!key || key === '0')) return null;
    let match;
    // The public search accepts names / playing aliases, but numeric UID
    // searches can return an empty list. Use the supplied name and verify the
    // returned UID exactly; never assume a name match establishes identity.
    const queries = key && key !== '0' ? [key] : wantedUid ? [wantedUid] : [];
    for (const query of queries) {
      if (!query) continue;
      const rows = await request(query, refresh);
      if (signal.aborted) return null;
      const exact = wantedUid
        ? rows.find((row) => clean(row?.uid) === wantedUid)
        : new Map(rows.filter((row) => playerUid(row?.uid) &&
          [clean(row.realname), clean(row.username2)].includes(key))
          .map((row) => [String(row.uid), row]));
      match = wantedUid ? exact : exact.size === 1 ? exact.values().next().value : null;
      if (match) break;
    }
    if (signal.aborted) return null;
    if (!match) return null;
    const matchedUid = clean(match.uid);
    // Only an exact UID match is allowed to teach the directory a real name.
    if (!playerUid(matchedUid) || (wantedUid && matchedUid !== wantedUid)) return null;
    const name = clean(match.realname);
    if (name) {
      remember(matchedUid, name);
      if (key) aliasNames.set(key, name);
    }
    return match;
  }

  function bind(node, alias, uid) {
    const name = known(alias, uid);
    node.textContent = playerLabel(name || (!playerUid(uid) ? clean(alias) : ''), uid);
    if (!name && !signal.aborted && (playerUid(uid) || clean(alias))) {
      void lookup(alias, uid).then(() => {
        if (!signal.aborted) {
          const learned = known(alias, uid);
          node.textContent = playerLabel(learned || (!playerUid(uid) ? clean(alias) : ''), uid);
        }
      });
    }
    return node;
  }

  return { bind, known, lookup, remember };
}
