export function filterPickerItems(items, query) {
  const needle = query.trim().toLowerCase()
  if (!needle) return items
  // A row may not have a name yet. Callers can also supply searchable
  // context, such as a folder path that need not take space in the list.
  const matches = (value) => String(value ?? '').toLowerCase().includes(needle)
  return items.filter(({ name, searchText }) => matches(name) || matches(searchText))
}
