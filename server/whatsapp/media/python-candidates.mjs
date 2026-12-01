export function getPythonCandidates() {
  const explicit = String(process.env.PYTHON_BIN || '').trim();
  const base = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
  return explicit ? [explicit, ...base.filter((c) => c !== explicit)] : base;
}
