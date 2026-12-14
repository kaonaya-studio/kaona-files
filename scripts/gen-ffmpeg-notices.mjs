// Generates licenses/ffmpeg/THIRD-PARTY-NOTICES.txt for the ffmpeg shipped in the Windows builds.
// `node scripts/gen-ffmpeg-notices.mjs <FFmpeg-Builds checkout at the build commit>`
//
// Run by hand when scripts/fetch-ffmpeg.mjs moves to another build, then commit the result:
// fetch-ffmpeg.mjs only copies the committed files, it never touches the network for them.
//
// The list of libraries comes from FFmpeg-Builds itself: every scripts.d/ script whose
// ffbuild_enabled() is true for win64 / lgpl-shared / 9.1, the same evaluation its generate.sh does.
// For each one, the licence files at the root of its repository, at the pinned commit, are copied.
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BUILDS_COMMIT = 'c749f2e6531ef8ff4b83c5babe7af739d5243aa6';
const FFMPEG_COMMIT = 'b19b76de5528db185d0887a931957afbb16d3194';
const TARGET = 'win64';
const VARIANT = 'lgpl-shared';
const ADDIN = '9.1';

// Built in the image but not linked into this variant: FFTW (GPL) only feeds rubberband,
// which the LGPL variants disable (`--disable-librubberband` in `ffmpeg -version`).
const NOT_LINKED = { '25-fftw3': 'only used by rubberband, disabled in LGPL builds' };

// Root files (or root folders, such as LICENSES/) whose name starts like a licence file.
const LICENCE_FILE = /^(licen[cs]e|copying|copyright|notice|unlicense|patents)/i;
// Licence files that are not at the root. "head:" keeps only the leading comment of a source file
// (header-only projects whose licence is written in each header).
const NV = ['dynlink_cuda.h', 'dynlink_cuviddec.h', 'dynlink_loader.h', 'dynlink_nvcuvid.h', 'dynlink_nvml.h', 'nvEncodeAPI.h'];
const EXTRA_FILES = {
  mingw: ['mingw-w64-libraries/winpthreads/COPYING'],
  ffnvcodec: NV.map((h) => `head:include/ffnvcodec/${h}`),
};

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, 'licenses', 'ffmpeg', 'THIRD-PARTY-NOTICES.txt');
const builds = process.argv[2];
if (!builds || !fs.existsSync(path.join(builds, 'scripts.d'))) {
  console.error('usage: node scripts/gen-ffmpeg-notices.mjs <FFmpeg-Builds checkout>');
  process.exit(1);
}
const head = execFileSync('git', ['-C', builds, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (head !== BUILDS_COMMIT) throw new Error(`FFmpeg-Builds est à ${head}, attendu ${BUILDS_COMMIT}`);

// Same evaluation as generate.sh, in bash, one subshell per script.
const scan = `
cd "$1"
for f in $(find scripts.d -name '*.sh' | sort); do (
  TARGET=${TARGET} VARIANT=${VARIANT} ADDINS=(${ADDIN}) ADDINS_STR=${ADDIN}
  eval "$(sed -n '/^ffbuild_ffver()/,/^}/p' util/vars.sh)"
  source util/dl_functions.sh
  source "$f" >/dev/null 2>&1
  ffbuild_enabled >/dev/null 2>&1 || exit 0
  [ -n "$SCRIPT_SKIP" ] && exit 0
  printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' "$f" "$SCRIPT_REPO" "\${SCRIPT_COMMIT:-$SCRIPT_REV}" "$SCRIPT_REPO2" "$SCRIPT_COMMIT2" "$(ffbuild_configure 2>/dev/null | tr '\\n' ' ')"
); done`;
const rows = execFileSync('bash', ['-c', scan, 'scan', builds], { encoding: 'utf8' })
  .trim().split('\n').map((l) => l.split('\t'))
  .filter(([, repo]) => repo);

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-notices-'));
const run = promisify(execFile);
const git = async (cwd, ...args) => (await run('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 << 20 })).stdout;

// Licence files of one repository at one ref (commit, tag or SVN revision).
async function licences(name, repo, ref) {
  if (repo.startsWith('https://svn.')) {
    // Only LAME uses SVN; its licence is COPYING (LGPL v2).
    const url = `${repo.replace('/svn/', '/svn/!svn/bc/' + ref + '/').replace(/\/$/, '')}/COPYING`;
    return [['COPYING', (await run('curl', ['-fsSL', url], { encoding: 'utf8' })).stdout]];
  }
  const dir = fs.mkdtempSync(path.join(work, 'r-'));
  await git(dir, 'init', '-q');
  try {
    await git(dir, 'fetch', '-q', '--depth', '1', '--filter=blob:none', repo, ref);
  } catch {
    // Servers that refuse a bare SHA: fetch everything without blobs, then read the commit.
    await git(dir, 'fetch', '-q', '--filter=blob:none', repo, '+refs/heads/*:refs/remotes/o/*', '+refs/tags/*:refs/tags/*');
    await git(dir, 'update-ref', 'FETCH_HEAD', ref);
  }
  const lsTree = async (what) => (await git(dir, 'ls-tree', what)).split('\n').filter(Boolean)
    .map((l) => { const [meta, n] = l.split('\t'); return [meta.split(' ')[1], n]; });
  const entries = (await lsTree('FETCH_HEAD')).filter(([, n]) => LICENCE_FILE.test(n));
  const files = [];
  for (const [type, n] of entries) {
    if (type === 'blob') files.push(n);
    else if (type === 'tree') {
      for (const [childType, child] of await lsTree(`FETCH_HEAD:${n}`)) {
        if (childType === 'blob') files.push(`${n}/${child}`);
      }
    }
  }
  files.sort().push(...(EXTRA_FILES[name] || []));
  const texts = [];
  for (const n of files) {
    const head = n.startsWith('head:');
    const file = head ? n.slice(5) : n;
    let text = await git(dir, 'show', `FETCH_HEAD:${file}`);
    if (head) text = (text.match(/^\s*\/\*[\s\S]*?\*\//) || [''])[0];
    if (text && !texts.some(([, t]) => t === text)) texts.push([head ? `${file} (leading comment)` : file, text]);
  }
  return texts;
}

// One entry per repository, fetched 8 at a time, written in scripts.d order.
const jobs = [];
for (const [file, repo, ref, repo2, ref2, conf] of rows) {
  const id = path.basename(file.replace(/\.sh$/, ''));
  const name = id.replace(/^\d+-/, '');
  if (NOT_LINKED[id]) { console.log(`- ${name} : ${NOT_LINKED[id]}`); continue; }
  jobs.push({ name, repo, ref, conf });
  if (repo2 && repo2 !== repo) jobs.push({ name: `${name} (${path.basename(repo2, '.git')})`, repo: repo2, ref: ref2, conf: '' });
}
const seen = new Set();
const unique = jobs.filter((j) => { const k = `${j.repo}@${j.ref}`; if (seen.has(k)) return false; seen.add(k); return true; });
let next = 0;
await Promise.all(Array.from({ length: 8 }, async () => {
  while (next < unique.length) {
    const job = unique[next++];
    try { job.texts = await licences(job.name, job.repo, job.ref); } catch (e) { job.texts = []; console.warn(`! ${job.name} : ${String(e.message).split('\n')[0]}`); }
    console.log(`${job.texts.length ? '✓' : '!'} ${job.name} : ${job.texts.map(([n]) => n).join(', ') || 'aucun fichier de licence'}`);
  }
}));
const missing = unique.filter((j) => !j.texts.length).map((j) => `${j.name} (${j.repo} @ ${j.ref})`);
const sections = unique.map((j) => [
  '='.repeat(78),
  j.name,
  `Source: ${j.repo} @ ${j.ref}`,
  ...(j.conf.trim() ? [`FFmpeg option: ${j.conf.trim()}`] : []),
  '='.repeat(78),
  ...j.texts.flatMap(([n, t]) => [`---- ${n}`, '', t.replace(/\r\n/g, '\n').trimEnd(), '']),
  '',
].join('\n'));
fs.rmSync(work, { recursive: true, force: true });

const header = `Third-party notices for the FFmpeg shipped with Kaona Files (resources/ffmpeg)
==============================================================================

ffmpeg.exe and its DLLs are FFmpeg ${FFMPEG_COMMIT.slice(0, 10)} (n9.1-7-gb19b76de55), built by
FFmpeg-Builds at commit ${BUILDS_COMMIT}, variant ${TARGET}-${VARIANT}-${ADDIN}.
FFmpeg itself is licensed under the GNU LGPL v3 (LICENSE.txt, COPYING.LGPLv3, COPYING.GPLv3).
How to get the corresponding source code: SOURCE.txt.

The DLLs also contain the libraries below, linked statically. For each one: the repository and
the exact commit (or tag, or SVN revision) built, as pinned in FFmpeg-Builds scripts.d/, and the
licence files found at the root of that repository at that commit, reproduced unchanged.

Limits of this list:
- Code vendored inside these repositories (git submodules, third_party/ folders) and the Rust
  crates compiled into rav1e and librsvg are covered by the licence files of those projects'
  own source trees, not reproduced here.
- The MinGW-w64 runtime and winpthreads are covered by the mingw-w64 entry. The GCC runtime
  libraries (libgcc, libstdc++, libgomp) are under the GPL v3 with the GCC Runtime Library
  Exception, which places no condition on the programs built with them.
- Not linked into this variant: ${Object.entries(NOT_LINKED).map(([k, v]) => `${k.replace(/^\d+-/, '')} (${v})`).join('; ')}.

Generated by scripts/gen-ffmpeg-notices.mjs in the Kaona Files repository.

`;
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, header + sections.join('\n'));
console.log(`\n${sections.length} entrées → ${path.relative(root, out)} (${(fs.statSync(out).size / 1024).toFixed(0)} Ko)`);
if (missing.length) {
  console.error(`\nSans fichier de licence trouvé, à compléter à la main :\n  ${missing.join('\n  ')}`);
  process.exitCode = 2;
}
