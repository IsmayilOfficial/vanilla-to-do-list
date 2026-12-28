export async function requestTaskBreakdown({
  title = '',
  description = '',
  category = 'General',
  existingSubtasks = [],
} = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('You appear to be offline. AI task breakdown requires an internet connection.');
  }

  const trimmedTitle = String(title || '').trim();
  const trimmedDesc = String(description || '').trim();
  if (!trimmedTitle && !trimmedDesc) {
    throw new Error('Add a task title or description before breaking it down with AI.');
  }

  let response;
  try {
    response = await fetch('/api/ai/breakdown', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: trimmedTitle,
        description: trimmedDesc,
        category: String(category || 'General').trim(),
        existingSubtasks: Array.isArray(existingSubtasks)
          ? existingSubtasks.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 20)
          : [],
      }),
    });
  } catch {
    throw new Error('Unable to reach the AI breakdown service. Check your connection and try again.');
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const message =
      (payload && typeof payload.error === 'string' && payload.error) ||
      `AI breakdown request failed (${response.status}).`;
    throw new Error(message);
  }

  const subtasks = Array.isArray(payload?.subtasks)
    ? payload.subtasks.map((s) => String(s || '').trim()).filter(Boolean)
    : [];

  if (subtasks.length === 0) {
    throw new Error('No new subtasks could be extracted from this task description.');
  }

  const suggestedEstimatedMinutes = Number.isFinite(Number(payload?.suggestedEstimatedMinutes))
    ? Math.max(0, Math.min(2400, Math.round(Number(payload.suggestedEstimatedMinutes))))
    : 0;

  return {
    subtasks,
    suggestedEstimatedMinutes,
  };
}
