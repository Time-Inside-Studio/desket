import { withIncident } from '../api';

export async function chat(name: string, input: object = {}) {
  const result = await window.platform.chat(name, input);
  if (result?.error) throw Error(withIncident(result.error, result.incidentId));
  return result;
}
