const httpChecks = {
  400: 'Compare the submitted path, query parameters and body with the endpoint’s validation rules.',
  401: 'Check whether the request sent the expected authentication scheme and whether the credential is still valid.',
  403: 'Check the caller’s permissions and resource ownership against the endpoint’s access rules.',
  404: 'Check the method, mount prefix and resolved path parameters. If the route matches, verify the resource exists.',
  405: 'Compare the selected method with the methods registered for this path and the Allow response header.',
  409: 'Check the current resource state and look for a duplicate submission or a conflicting update.',
  413: 'Compare the request size with the limits on the host and any proxy in front of it.',
  415: 'Compare the request Content-Type and body encoding with the endpoint’s accepted formats.',
  422: 'Inspect the validation errors and compare each rejected field with the expected type and constraints.',
  429: 'Check the rate limit and any Retry-After header. Wait for the limit to reset before retrying.',
  502: 'Check the gateway’s upstream address and the response it received from the dependency.',
  503: 'Check service readiness and recent dependency failures around the request time.',
  504: 'Compare the gateway timeout with downstream timings and look for a stalled dependency.',
};

function failedCalls(trace) {
  if (!trace) return [];
  const failed = trace.spans.filter(span => span.outcome === 'error');
  const parents = new Set(failed.map(span => span.parentSpanId));
  // A failed server span and its calling client often describe the same failure.
  return failed.filter(span => !parents.has(span.spanId) && (span.kind === 'client' || span.parentSpanId));
}

export function diagnosticHints(entry) {
  if (entry.pending || !entry.failures.length) return [];
  const hints = [];
  const calls = failedCalls(entry.trace);
  const codes = [...new Set(entry.logs?.filter(event => event.level === 'error').map(event => event.code))];

  if (entry.kind === 'timeout' || entry.kind === 'transport') {
    const timeout = entry.kind === 'timeout';
    const action = timeout
      ? 'Check server logs and dependency timings for the request window.'
      : 'Check the server address, listener and browser network details for a connection or transport failure.';
    const retry = ['GET', 'HEAD', 'OPTIONS'].includes(entry.method)
      ? '' : ' Verify whether the operation completed before retrying.';
    hints.push({ evidence: timeout ? 'The request timed out.' : 'The browser could not complete the request.', action: action + retry });
  }

  if (entry.status >= 400) {
    hints.push({
      evidence: `HTTP ${entry.status} returned by the endpoint.`,
      action: httpChecks[entry.status] ?? (entry.status >= 500
        ? 'Inspect the server error log for this request and check the failing handler or dependency.'
        : 'Review the response and compare the request with the endpoint’s documented requirements.'),
    });
  }

  if (entry.kind === 'partial' || entry.kind === 'graphql_error') {
    const field = entry.graphqlPath ? ` at ${entry.graphqlPath}` : '';
    const observed = entry.kind === 'partial' ? 'GraphQL returned data and errors' : 'GraphQL returned errors';
    const action = entry.graphqlPath
      ? 'Check the resolver for this field and its inputs. Compare the error path with the returned data.'
      : 'Check the operation name, variables and schema against the GraphQL errors.';
    hints.push({ evidence: observed + field + '.', action });
  } else if (entry.kind === 'invalid_envelope') {
    hints.push({ evidence: 'The response has an invalid GraphQL structure.', action: 'Check that the endpoint returns a GraphQL object with data or errors.' });
  } else if (entry.kind === 'non_json' || entry.kind === 'invalid_json') {
    hints.push({
      evidence: entry.kind === 'invalid_json' ? 'The response declared JSON but could not be parsed.' : 'The GraphQL response was not readable as JSON.',
      action: 'Inspect the response preview and Content-Type. Check for an HTML error page or a serialization failure.',
    });
  }

  for (const call of calls) {
    const status = call.statusCode ? `HTTP ${call.statusCode}` : 'failure without an HTTP status';
    const label = call.kind === 'client' ? `Outbound call from ${call.service}` : call.service;
    hints.push({
      evidence: `${label} · ${call.operation} · ${status}`,
      action: call.kind === 'client'
        ? 'Check the destination and the caller’s connection logs. The downstream service’s internal cause is unknown.'
        : 'Inspect this service’s logs for the trace ID and check its health at the time of the call.',
    });
  }
  if (codes.length) {
    hints.push({ evidence: `Host error events: ${codes.join(', ')}.`, action: 'Look up these event codes in the host application and inspect the conditions that emitted them.' });
  }
  if (entry.checks.some(result => !result.passed &&
      (result.check.type !== 'graphql_no_errors' || !entry.failures.includes('GraphQL error')))) {
    hints.push({ evidence: 'A response check failed.', action: 'Compare the failed check’s expected status or field with the response. Verify the contract before changing the check.' });
  }
  if (!hints.length) {
    hints.push({ evidence: 'The request failed.', action: 'Inspect the failed checks and available trace for the operation that reported the error.' });
  }
  if (entry.trace?.truncated || (entry.trace && !entry.trace.hasRoot)) {
    hints.push({ evidence: 'The trace is incomplete.', action: 'Check the missing spans or service logs before drawing conclusions about the cause.' });
  } else if (!entry.trace && (entry.status >= 500 || entry.failures.includes('GraphQL error'))) {
    hints.push({ evidence: 'No trace is available. The downstream cause is unknown.', action: 'Check the handler logs around the request time for a failed dependency.' });
  }
  return hints;
}
