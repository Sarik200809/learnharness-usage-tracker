# Other ways to install Usage

Most people should install from **Settings → Community plugins → Browse** (see the
[README](../README.md#install)).

## Install by hand

1. Download `usage-tracker-<version>.zip` from the latest
   [release](https://github.com/Sarik200809/learnharness-usage-tracker/releases/latest).
2. In LearnHarness, open **Settings → Community plugins** and copy the plugins directory path.
3. Extract the zip into that directory. You should end up with
   `<plugins directory>/usage-tracker/dist/manifest.json`.
4. Click **Refresh**, enable **Usage**, and open it from the sidebar.

No Node or npm needed. Or clone it straight into the plugins directory (the built `dist/` is
committed, so there's no build step):

```sh
git clone https://github.com/Sarik200809/learnharness-usage-tracker.git "<plugins directory>/usage-tracker"
```

To update a copy installed by hand, replace the `usage-tracker/dist/` folder (or
`git pull`), then restart LearnHarness. Keep `usage-tracker/data/`.

## Switch a hand-installed copy to the catalog

The catalog only installs over an empty spot and only
updates copies it installed itself. To switch: close LearnHarness, move
`<plugins directory>/usage-tracker/data/` somewhere safe, delete the `usage-tracker` folder,
start LearnHarness and install from Browse, then put `data/` back (with Usage disabled) and
restart before enabling it.
