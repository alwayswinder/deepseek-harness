// Keep `pnpm run clean` working after upstream moves or retires a package.
//
// The upstream cleaner refuses to delete a manifest-less directory under
// packages/*/* when it still contains entries outside its known generated set
// (node_modules, lib, .typecheck, *.tsbuildinfo). A native/ build directory is
// such an entry, so an upstream CUA move left packages/experimental/cua-*/
// native behind and every full build stopped in the clean step. The upstream
// cleanup guide tells people to remove those outputs by hand; this helper does
// it automatically and reversibly for this checkout:
//
//   - only manifest-less packages under packages/*/* are candidates;
//   - every top-level entry must be a known generated output;
//   - git must not track any file under the directory;
//   - the whole directory is moved into .cache/retired-package-residue/<time>/
//     inside the checkout, never deleted.
//
// Anything else is left untouched and reported, so clean still fails safely.
// Run from build.bat right before the clean step. --dry-run prints the
// decision without touching the filesystem; --root <directory> is for tests.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const knownOrphanEntries = new Set(['node_modules', 'lib', '.typecheck'])
// Entries upstream's cleaner does not know yet, but which are generated output
// for the packages that moved out of packages/experimental/ (see the
// cua-native-cleanup upgrade guide for v0.3.0-rc.2).
const knownRetiredEntries = new Set(['native', 'cua-helper.json'])
const allowedEntries = new Set([...knownOrphanEntries, ...knownRetiredEntries])

function parseArgs(argv) {
  const options = { root: undefined, dryRun: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--root') {
      options.root = argv[index + 1]
      index += 1
    } else {
      console.error(`[residue] unknown argument: ${arg}`)
      process.exit(2)
    }
  }
  return options
}

function childDirectories(path) {
  try {
    return readdirSync(path, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && !entry.isSymbolicLink())
      .map(entry => entry.name)
  } catch (error) {
    if (error && error.code === 'ENOENT') return []
    throw error
  }
}

const options = parseArgs(process.argv.slice(2))
const root = resolve(options.root ?? resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'))
const packagesDirectory = join(root, 'packages')
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-')
const quarantineRoot = join(root, '.cache', 'retired-package-residue', stamp)

const moved = []
const manual = []

for (const group of childDirectories(packagesDirectory)) {
  for (const name of childDirectories(join(packagesDirectory, group))) {
    const packageDirectory = join(packagesDirectory, group, name)
    if (existsSync(join(packageDirectory, 'package.json'))) continue

    const entries = readdirSync(packageDirectory)
    const unknown = entries.filter(entry => !knownOrphanEntries.has(entry) && !entry.endsWith('.tsbuildinfo'))
    // Upstream clean already handles directories that contain only its known residue.
    if (unknown.length === 0) continue

    const repoPath = ['packages', group, name].join('/')
    const unexpected = entries.filter(entry => !allowedEntries.has(entry) && !entry.endsWith('.tsbuildinfo'))
    if (unexpected.length > 0) {
      manual.push(`${repoPath} contains entries this helper does not recognize as build output: ${unexpected.join(', ')}`)
      continue
    }

    let tracked = ''
    try {
      tracked = execFileSync('git', ['-C', root, 'ls-files', '--', repoPath], { encoding: 'utf8' }).trim()
    } catch (error) {
      manual.push(`${repoPath}: cannot check git-tracked files: ${error instanceof Error ? error.message : String(error)}`)
      continue
    }
    if (tracked !== '') {
      manual.push(`${repoPath} has no package.json but still has tracked files (${tracked.split(/\r?\n/).slice(0, 3).join(', ')}); left untouched`)
      continue
    }

    const destination = join(quarantineRoot, ...repoPath.split('/'))
    if (options.dryRun) {
      console.log(`[residue] would move ${repoPath} -> ${relative(root, destination)}`)
      moved.push(repoPath)
      continue
    }
    try {
      mkdirSync(dirname(destination), { recursive: true })
      renameSync(packageDirectory, destination)
      console.log(`[residue] moved retired package output ${repoPath} -> ${relative(root, destination)} (kept for restore)`)
      moved.push(repoPath)
    } catch (error) {
      manual.push(`${repoPath}: could not move to ${relative(root, destination)}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}

if (manual.length > 0) {
  for (const message of manual) console.error(`[residue] needs manual review before clean: ${message}`)
  console.error('[residue] nothing else was deleted; move or inspect the named entry, then rerun the update.')
  process.exit(1)
}
if (options.dryRun && moved.length > 0) console.log(`[residue] dry run: ${moved.length} directory(ies) would be moved; nothing changed`)
else if (moved.length > 0) console.log(`[residue] ${moved.length} retired package output root(s) moved under .cache/retired-package-residue/${stamp}; restore from there if needed`)
