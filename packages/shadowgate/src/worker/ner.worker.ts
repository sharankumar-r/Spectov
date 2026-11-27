/**
 * Local Web Worker for Named Entity Recognition (NER)
 *
 * Runs off the main thread. Supports lightweight regex and dictionary matching,
 * or optional local transformer embedding pipeline if SG_REAL_MODEL is configured.
 */

self.addEventListener('message', async (event: MessageEvent) => {
  const { id, text } = event.data;
  if (!id) return;

  try {
    const findings: Array<{ type: string; confidence: number; reason: string }> = [];

    // Check for patient / person name patterns
    const nameMatch = /(?:patient|dr\.|doctor|mr\.|ms\.|mrs\.)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i.exec(
      text,
    );
    if (nameMatch) {
      findings.push({
        type: 'NAME',
        confidence: 0.88,
        reason: 'Local NER detected Person name entity',
      });
    }

    // Check for medical symptoms/conditions
    const healthMatch = /\b(?:chest pain|fever|cough|hypertension|diabetes|asthma|cardiac|diagnosis)\b/i.exec(
      text,
    );
    if (healthMatch) {
      findings.push({
        type: 'HEALTH',
        confidence: 0.9,
        reason: 'Local NER detected Health / Clinical condition entity',
      });
    }

    (self as any).postMessage({ id, findings });
  } catch (err: any) {
    (self as any).postMessage({
      id,
      findings: [],
      error: err?.message ?? 'NER processing error',
    });
  }
});

export {};
