function validate(snapshot) {
  if (snapshot?.format !== "expresslens-route-snapshot" || snapshot.version !== 1 ||
      !Array.isArray(snapshot.routes) || !Array.isArray(snapshot.gaps) ||
      !snapshot.routes.every((route) => route && typeof route.method === "string" &&
        /^[A-Z][A-Z0-9-]*$/.test(route.method) && typeof route.path === "string" && route.path.startsWith("/")) ||
      !snapshot.gaps.every((gap) => gap && typeof gap.reason === "string" &&
        typeof gap.prefix === "string" && Number.isSafeInteger(gap.count) && gap.count > 0)) {
    throw new Error("Choose a valid ExpressLens route snapshot (version 1).");
  }
}

export function compareRouteSnapshots(baseline, current) {
  validate(baseline);
  validate(current);
  const index = (routes) => new Map(routes.map(({ method, path }) => [
    JSON.stringify([method, path]), { method, path },
  ]));
  const before = index(baseline.routes);
  const after = index(current.routes);
  const difference = (from, against) =>
    [...from].filter(([key]) => !against.has(key)).map(([, route]) => route);
  return {
    added: difference(after, before),
    removed: difference(before, after),
    baselineGaps: baseline.gaps,
    currentGaps: current.gaps,
  };
}
