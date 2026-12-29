import { Folder } from 'lucide-react'
import { Dialog } from './ui'

/** Asks for a folder: one that exists, or the name of a new one. */
export default function FolderDialog({ title, action, value = '', folders, onDone, onClose }: {
  title: string
  action: string
  value?: string
  folders: string[]
  /** An empty name means no folder. */
  onDone: (folder: string) => void
  onClose: () => void
}) {
  return (
    <Dialog title={title} onClose={onClose}>
      {folders.length > 0 && (
        <ul className="folder-list">
          {folders.map((folder) => (
            <li key={folder}>
              <button type="button" className="button wide" onClick={() => onDone(folder)}>
                <Folder size={16} /> <span>{folder}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const name = String(new FormData(e.currentTarget).get('folder')).trim()
          if (name) onDone(name)
        }}
      >
        <div className="field">
          <label htmlFor="folder">{folders.length ? 'Or a new folder' : 'Folder name'}</label>
          <input id="folder" name="folder" defaultValue={value} maxLength={60} required autoComplete="off" />
        </div>
        <button type="submit" className="button primary">{action}</button>
      </form>
    </Dialog>
  )
}
