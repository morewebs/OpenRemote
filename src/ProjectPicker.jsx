import { FolderSimple, House, Plus } from '@phosphor-icons/react'
import PickerMenu from './PickerMenu.jsx'
import { isMobile } from './platform.js'
import { usePrivacyMode } from './privacy.js'
import { duplicatedNames, folderless, projectName } from './projects.js'
import './project-picker.css'

const HOME = '__none__'

export default function ProjectPicker({ projects, selectedId, note, opener, onChoose, onClose, onAdd }) {
  const privacy = usePrivacyMode()
  const liveProjects = projects.filter((project) => !folderless(project))
  const duplicates = duplicatedNames(liveProjects)
  const items = [
    { id: HOME, name: 'No project', searchText: 'Home folder', subline: 'Starts in the home folder' },
    ...liveProjects.map((project) => {
      const name = projectName(project)
      const path = project.folders[0]
      return {
        id: project.id,
        name,
        group: 'Projects',
        veiled: true,
        subline: duplicates.has(name) ? path : null,
        searchText: privacy ? undefined : path,
        note: privacy ? undefined : path,
      }
    }),
  ]

  return (
    <PickerMenu
      label="Project"
      className="project-picker"
      portal
      place={isMobile ? 'above' : 'below'}
      searchPlaceholder="Search projects"
      items={items}
      groups
      selectedId={selectedId ?? HOME}
      renderIcon={(item) => item.id === HOME
        ? <House size={16} aria-hidden="true" />
        : <FolderSimple size={16} aria-hidden="true" />}
      renderSubline={(item) => item.subline && (
        <span className={item.veiled ? 'project-picker-detail pv' : 'project-picker-detail'}>
          {item.subline}
        </span>
      )}
      note={note}
      opener={opener}
      onChoose={(id) => onChoose(id === HOME ? null : id)}
      onClose={onClose}
      footer={onAdd && (
        <button type="button" onClick={onAdd}>
          <Plus size={15} weight="bold" aria-hidden="true" /> Add project…
        </button>
      )}
    />
  )
}
