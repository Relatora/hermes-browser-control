/** Just enough of `chrome.storage` for code that only reads and writes it. */
export function fakeStorage() {
  const area = () => {
    const data: Record<string, unknown> = {};
    return {
      get: async (key: string) => (key in data ? { [key]: structuredClone(data[key]) } : {}),
      set: async (values: object) => void Object.assign(data, structuredClone(values)),
      remove: async (key: string) => void delete data[key],
    };
  };
  return { storage: { local: area(), session: area() } };
}
