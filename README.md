# Gestura

Four-finger touchpad gestures for GNOME Shell 51 on Wayland: minimize, restore,
and move windows between workspaces. No daemon, root access, or special input
permissions.

## Features

| Gesture | Action |
| --- | --- |
| Four-finger swipe down | Minimize the focused window |
| Four-finger swipe up | Restore the most recently minimized window |
| Four-finger swipe left/right | Move the focused window between workspaces (opt-in) |

The restore stack is LIFO and tracks eligible, minimizable normal/dialog windows
regardless of how they were minimized. It retains the newest 32 entries; older
entries are dropped. Other gestures are left to GNOME.

## Requirements

- GNOME Shell **51** running on **Wayland**
- A touchpad with four-finger swipe support
- `gnome-extensions` (provided by GNOME)
- `glib-compile-schemas` and Python 3 (only when building from source)

Gestura is not currently intended for GNOME Shell versions other than 51 or
X11 sessions.

## Install

### Option A: Install a release (recommended)

1. Download the ZIP from [GitHub Releases](https://github.com/SakibShahariar/gestura/releases).
2. From the directory containing the downloaded file, run:

   ```sh
   gnome-extensions install --force ./gestura@sakibshahariar.github.io.shell-extension.zip
   ```

3. **Log out and back in.** GNOME Shell 51 discovers newly installed extensions
   at session startup.
4. Enable Gestura:

   ```sh
   gnome-extensions enable gestura@sakibshahariar.github.io
   ```

5. Open its preferences:

   ```sh
   gnome-extensions prefs gestura@sakibshahariar.github.io
   ```

### Option B: Build and install from source

This creates the same distributable ZIP from the current checkout:

```sh
git clone https://github.com/SakibShahariar/gestura.git
cd gestura
python3 scripts/package.py
gnome-extensions install --force ./gestura@sakibshahariar.github.io.shell-extension.zip
```

Then log out and back in, and enable Gestura with the command shown in Option A.
The packaging script compiles the GSettings schema and includes only runtime
files in the ZIP; it does not install anything system-wide.

### Option C: Link a checkout for development

To run directly from a working tree instead of installing a ZIP:

```sh
git clone https://github.com/SakibShahariar/gestura.git
cd gestura
# Compile the GSettings schema in-place; the packaging script does this
# automatically for ZIP installs, but a development symlink needs this step.
glib-compile-schemas --strict schemas/
mkdir -p ~/.local/share/gnome-shell/extensions
ln -s "$PWD" ~/.local/share/gnome-shell/extensions/gestura@sakibshahariar.github.io
```

Log out and back in, then enable the extension. When changing source files,
log out and back in again to load the updated code. This development method
does not create an independently managed copy of the extension.

## Update

### Update a release or source-built installation

1. Download the newest ZIP from [GitHub Releases](https://github.com/SakibShahariar/gestura/releases),
   or build a fresh ZIP from the updated source checkout with
   `python3 scripts/package.py`.
2. Install it over the existing user installation:

   ```sh
   gnome-extensions install --force ./gestura@sakibshahariar.github.io.shell-extension.zip
   ```

   You do not need to uninstall the previous version first.
3. Log out and back in so GNOME Shell loads the replaced files.
4. If Gestura is not active afterward, enable it:

   ```sh
   gnome-extensions enable gestura@sakibshahariar.github.io
   ```

### Update a development checkout

```sh
cd /path/to/gestura
git pull --ff-only
```

Then log out and back in. A linked checkout uses the files in that directory
directly, so there is no ZIP installation step.

## Manage, disable, or uninstall

Use the extension UUID `gestura@sakibshahariar.github.io`:

```sh
gnome-extensions info gestura@sakibshahariar.github.io
gnome-extensions disable gestura@sakibshahariar.github.io
gnome-extensions enable gestura@sakibshahariar.github.io
gnome-extensions uninstall gestura@sakibshahariar.github.io
```

Uninstalling removes the user-installed extension. For a development symlink,
remove the symlink from
`~/.local/share/gnome-shell/extensions/gestura@sakibshahariar.github.io`
instead; keep or delete your source checkout separately.

## Preferences

Open with `gnome-extensions prefs gestura@sakibshahariar.github.io`.

| Setting | Default |
| --- | --- |
| Minimize on swipe down | On |
| Restore on swipe up | On |
| Move window on horizontal swipe | Off |
| Gesture sensitivity | 100 (40-300) |
| Swipe strictness | Balanced (Relaxed / Balanced / Strict) |
| Focus restored windows | Off |
| Show on-screen feedback | On |

In normal mode Gestura replaces swipe-up-to-overview; enabling workspace moves
also replaces GNOME's horizontal workspace switching. The overview and
workspaces stay available via the keyboard and Activities. Details are in
[docs/wayland-gesture-investigation.md](docs/wayland-gesture-investigation.md).

## Troubleshooting

- **Not listed after install:** log out and back in, then check
  `gnome-extensions list`.
- **Preferences report that `schemas/gschemas.compiled` is missing:** this
  usually means a development symlink was created without compiling its schema.
  From the source checkout run
  `glib-compile-schemas --strict schemas/`, then reopen Preferences. For a
  ZIP installation, rebuild and reinstall using `python3 scripts/package.py`
  and `gnome-extensions install --force ./gestura@sakibshahariar.github.io.shell-extension.zip`.
- **Installed but inactive:** run
  `gnome-extensions info gestura@sakibshahariar.github.io` and enable it.
- **No action on a swipe:** check the preference switches, window focus, and
  swipe length; the journal logs `performed` or `no-op`.
- **Inspect logs:** `journalctl --user -f | grep Gestura`.
- **Still failing:** check the GNOME Shell version and session type with
  `gnome-shell --version` and `echo "$XDG_SESSION_TYPE"`; Gestura requires
  GNOME Shell 51 on Wayland.

## Development

```sh
npm test                    # unit tests
npm run benchmark           # recognizer timing + CI guard
python3 scripts/package.py  # distributable ZIP
```

See [AGENTS.md](AGENTS.md) for project rules and
[GitHub Issues](https://github.com/SakibShahariar/gestura/issues) for the roadmap.

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).
