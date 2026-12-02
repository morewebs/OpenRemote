// Plugins > Discover: every plugin the marketplaces offer,
// read from their cached catalogs. Opening it fetches any catalog over a
// day old - nothing refreshes in the background.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  CaretDown,
  CaretUp,
  FunnelSimple,
  MagnifyingGlass,
  Warning,
  X,
} from '@phosphor-icons/react'
import { useConsole } from './state/console.jsx'
import LoadingIndicator from './LoadingIndicator.jsx'
import PickerMenu from './PickerMenu.jsx'
import PluginCard from './PluginCard.jsx'
import PluginNewSection from './PluginNewSection.jsx'
import { newPluginEntries } from './plugin-new.js'
import PluginDetailModal from './PluginDetailModal.jsx'
import {
  entriesWithSharedTitles,
  groupEntriesByCategory,
  isStale,
  searchEntries,
} from './plugins.js'
import { errorCopy } from './error-copy.js'

const EMPTY_CATALOG = []

export default function PluginDiscover({ onInstall, toolbarHost, active }) {
  const { catalog, marketplaces, refreshMarketplace } = useConsole()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [market, setMarket] = useState('')
  const [inspectedEntry, setInspectedEntry] = useState(null)
  const [expandedCategories, setExpandedCategories] = useState(() => new Set())
  const [dismissedErrors, setDismissedErrors] = useState(() => new Set())
  const [fetching, setFetching] = useState([])
  // A refresh whose request threw before any marketplace record could carry the
  // answer. Kept apart from the record's own error so a failure that says
  // nothing still says something here.
  const [refreshError, setRefreshError] = useState(null)
  const [picker, setPicker] = useState(null)
  const hidePicker = useCallback(() => setPicker(null), [])
  const openPicker = (kind) => (e) => {
    const opener = e.currentTarget
    setPicker((current) => current?.kind === kind ? null : { kind, opener })
  }
  useEffect(() => {
    if (!active) hidePicker()
  }, [active, hidePicker])

  const refreshOne = async (name) => {
    setFetching((curr) => (curr.includes(name) ? curr : [...curr, name]))
    setRefreshError((curr) => (curr?.name === name ? null : curr))
    // A dismissal is about the failure the person was looking at, not about that
    // marketplace for ever: a refresh they asked for has to be able to report its
    // own failure, or the card stays hidden until the window is reloaded and
    // Discover goes on saying no catalog has been fetched while one is failing.
    setDismissedErrors((curr) => {
      if (!curr.has(name)) return curr
      const next = new Set(curr)
      next.delete(name)
      return next
    })
    try {
      await refreshMarketplace(name)
    } catch (err) {
      // A marketplace record carries the error when the fetch itself answered
      // badly; a throw means the request never landed, and that used to leave
      // the list looking merely empty. Same card as the record errors, with the
      // same Try again.
      setRefreshError({ name, message: errorCopy(err) })
    } finally {
      setFetching((curr) => curr.filter((n) => n !== name))
    }
  }

  // Opening Discover fetches each catalog that is on and over a day old.
  useEffect(() => {
    const stale = (marketplaces ?? []).filter((m) => isStale(m))
    if (!stale.length) return
    for (const m of stale) {
      refreshOne(m.name)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const all = catalog?.entries ?? EMPTY_CATALOG
  const featured = useMemo(() => newPluginEntries(all), [all])
  const sharedTitles = useMemo(() => entriesWithSharedTitles(all), [all])
  const on = (marketplaces ?? []).filter((m) => m.enabled)
  const failed = on.filter((m) => m.error && !dismissedErrors.has(m.name))

  const handleRetry = (name) => {
    setDismissedErrors((prev) => {
      const next = new Set(prev)
      next.delete(name)
      return next
    })
    refreshOne(name)
  }

  const handleDismiss = (name) => {
    setDismissedErrors((prev) => new Set([...prev, name]))
  }

  const toggleCategory = (catKey) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev)
      if (next.has(catKey)) {
        next.delete(catKey)
      } else {
        next.add(catKey)
      }
      return next
    })
  }

  const isFiltering = Boolean(query.trim() || category || market)

  const shown = useMemo(() => {
    if (!isFiltering) return []
    return searchEntries(all, { query, category, marketplace: market })
  }, [isFiltering, all, query, category, market])

  const allGroups = useMemo(() => groupEntriesByCategory(all), [all])

  const categoryOptions = useMemo(
    () => allGroups.map((g) => ({ value: g.category, label: g.label })),
    [allGroups],
  )

  const groups = isFiltering ? [] : allGroups

  if (!on.length) {
    return (
      <div className="pg-discover-view">
        <p className="pn-empty">
          {(marketplaces ?? []).length === 0
            ? 'No marketplaces yet. Add one under Marketplaces.'
            : 'Every marketplace is off. Turn one on under Marketplaces.'}
        </p>
      </div>
    )
  }

  // Keep Discover's query and filters with its results, even though the
  // controls share the page's navigation rail.
  const selectedCategory = categoryOptions.find((opt) => opt.value === category)?.label
  const tools = toolbarHost && active && createPortal(
    <div className="pg-toolbar" role="search" aria-label="Plugin catalog">
      <div className="pg-search-box">
        <MagnifyingGlass size={15} className="pg-search-icon" />
        <input
          type="text"
          className="pg-search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search plugins"
          spellCheck={false}
          autoComplete="off"
          aria-label="Search plugins"
        />
        {query && (
          <button
            type="button"
            className="pg-search-clear"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            title="Clear search"
          >
            <X size={13} weight="bold" />
          </button>
        )}
      </div>

      <div className="pg-filter-group" role="group" aria-label="Filters">
        <FunnelSimple size={15} className="pg-filter-icon" aria-hidden="true" />
        <button
          type="button"
          className="pg-select"
          data-picker="plugins"
          data-filtered={Boolean(category) || undefined}
          onClick={openPicker('category')}
          aria-label="Category"
          aria-description={selectedCategory}
          aria-haspopup="listbox"
          aria-expanded={picker?.kind === 'category'}
        >
          <span>{selectedCategory ?? 'Category'}</span>
          <CaretDown size={11} aria-hidden="true" />
        </button>
        {picker?.kind === 'category' && (
          <PickerMenu
            label="Category"
            searchPlaceholder="Search categories"
            items={[
              { id: '', name: 'All categories' },
              ...categoryOptions.map((opt) => ({ id: opt.value, name: opt.label })),
            ]}
            groups={null}
            selectedId={category}
            onChoose={(id) => {
              setCategory(id)
              setPicker(null)
            }}
            onClose={hidePicker}
            opener={picker.opener}
            align="right"
          />
        )}

        <button
          type="button"
          className="pg-select"
          data-picker="plugins"
          data-filtered={Boolean(market) || undefined}
          onClick={openPicker('market')}
          aria-label="Marketplace"
          aria-description={market || undefined}
          aria-haspopup="listbox"
          aria-expanded={picker?.kind === 'market'}
          title={market || undefined}
        >
          <span>{market || 'Marketplace'}</span>
          <CaretDown size={11} aria-hidden="true" />
        </button>
        {picker?.kind === 'market' && (
          <PickerMenu
            label="Marketplace"
            searchPlaceholder="Search marketplaces"
            items={[
              { id: '', name: 'All marketplaces' },
              ...on.map((m) => ({ id: m.name, name: m.name })),
            ]}
            groups={null}
            selectedId={market}
            onChoose={(id) => {
              setMarket(id)
              setPicker(null)
            }}
            onClose={hidePicker}
            opener={picker.opener}
            align="right"
          />
        )}
      </div>
    </div>,
    toolbarHost,
  )

  return (
    <div className="pg-discover-view">
      {tools}
      {refreshError && (
        <div className="pg-errors">
          {/* The request never reached the catalogue, so no marketplace record
              carries the reason: this card is the reason, and its button is the
              same Try again the record errors use. */}
          <div className="pg-error-card" role="alert">
            <div className="pg-error-card-main">
              <Warning size={16} weight="bold" className="pg-error-icon" />
              <div className="pg-error-content">
                <h4 className="pg-error-title">Couldn&apos;t refresh {refreshError.name}</h4>
                <p className="pg-error-msg">{refreshError.message}</p>
              </div>
            </div>
            <div className="pg-error-actions">
              <button
                type="button"
                className="pn-btn pg-error-btn"
                onClick={() => handleRetry(refreshError.name)}
              >
                Try again
              </button>
            </div>
          </div>
        </div>
      )}

      {failed.length > 0 && (
        <div className="pg-errors">
          {failed.map((m) => (
            <div key={m.name} className="pg-error-card" role="alert">
              <div className="pg-error-card-main">
                <Warning size={16} weight="bold" className="pg-error-icon" />
                <div className="pg-error-content">
                  <h4 className="pg-error-title">Couldn&apos;t refresh {m.name}</h4>
                  <p className="pg-error-msg">{m.error}</p>
                </div>
              </div>
              <div className="pg-error-actions">
                <button
                  type="button"
                  className="pn-btn pg-error-btn"
                  onClick={() => handleRetry(m.name)}
                >
                  Try again
                </button>
                <button
                  type="button"
                  className="pn-btn pg-error-btn"
                  onClick={() => handleDismiss(m.name)}
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {isFiltering ? (
        <div className="pg-catalog-filtered">
          <p className="pg-count-banner">
            Showing {shown.length} of {all.length} plugins
          </p>
          {shown.length === 0 ? (
            <p className="pn-empty">No plugins match your search.</p>
          ) : (
            <div className="pg-catalog-grid">
              {shown.map((e) => (
                <PluginCard
                  key={e.id ?? `${e.marketplace ?? ''}:${e.name}`}
                  entry={e}
                  showSource={sharedTitles.has(e)}
                  onInstall={onInstall}
                  onInspect={setInspectedEntry}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="pg-sections">
          {all.length === 0 && !fetching.length && (
            <p className="pn-empty">
              No marketplace has answered yet. Refresh one under Marketplaces to see its plugins.
            </p>
          )}
          {all.length === 0 && fetching.length > 0 && (
            <LoadingIndicator label="Reading marketplace catalogs" />
          )}
          <PluginNewSection
            entries={featured}
            sharedTitles={sharedTitles}
            onInstall={onInstall}
            onInspect={setInspectedEntry}
          />
          {groups.map((group) => {
            const isExpanded = expandedCategories.has(group.category)
            const sliced = isExpanded ? group.entries : group.entries.slice(0, 6)
            const hasMore = group.entries.length > 6
            const remaining = group.entries.length - 6

            return (
              <section key={group.category} className="pg-section">
                <div className="pg-section-head">
                  <h3 className="pg-section-title">{group.label}</h3>
                  <span className="pg-section-count">{group.entries.length}</span>
                </div>
                <div className="pg-catalog-grid">
                  {sliced.map((e) => (
                    <PluginCard
                      key={e.id ?? `${e.marketplace ?? ''}:${e.name}`}
                      entry={e}
                      showSource={sharedTitles.has(e)}
                      onInstall={onInstall}
                      onInspect={setInspectedEntry}
                    />
                  ))}
                </div>
                {hasMore && (
                  <button
                    type="button"
                    className="pg-expand-btn"
                    onClick={() => toggleCategory(group.category)}
                  >
                    {isExpanded ? (
                      <>
                        <span>Show less</span>
                        <CaretUp size={13} weight="bold" />
                      </>
                    ) : (
                      <>
                        <span>Show {remaining} more</span>
                        <CaretDown size={13} weight="bold" />
                      </>
                    )}
                  </button>
                )}
              </section>
            )
          })}
        </div>
      )}

      {inspectedEntry && (
        <PluginDetailModal
          entry={inspectedEntry}
          onClose={() => setInspectedEntry(null)}
          onInstall={onInstall}
        />
      )}
    </div>
  )
}
