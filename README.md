ClaferMooVisualizer
===================

##### v0.7.1

Visualizes a set of non-dominated optimal variants (Pareto Front) and allows for exploration and trade-off analysis.
Read more in the paper [Visualization and Exploration of Optimal Variants in Product Line Engineering](https://doi.org/10.1145/2491627.2491647). The current version can be used outside the product line domain: various design optimization problems, architecture exploration, packaging problems are supported.

ClaferMooVisualizer is part of Clafer Tools.
Read more in the paper [Clafer Tools for Product Line Engineering](https://doi.org/10.1145/2499777.2499779).

### Live demo

* [ClaferMooVisualizer](https://wiselab.uwaterloo.ca/clafervisualizer/), with the wikis [Clafer Model Wiki](https://wiselab.uwaterloo.ca/modelwiki/), [Railway Wiki](https://wiselab.uwaterloo.ca/railwaywiki/), and [Traffic Lights Wiki](https://wiselab.uwaterloo.ca/trafficlightswiki/), whose buttons open their models in the web tools

If the demo is down or you encounter a bug, please email [Michał Antkiewicz](mailto:michal.antkiewicz@uwaterloo.ca).

### Background

See [clafer.org](http://clafer.org).

### Functions

1. Displays all the non-dominated optimal product configurations as a *Bubble Front Graph* (up to 4 dimensions), a *Feature and Quality Matrix*, a *Spider Chart*, and as *Parallel Coordinates Chart*.
2. Allows to compare and analyze product configurations.
3. Allows for filtering by feature and by quality range.
4. Supports multiple solver backends.

Only static Clafer models are supported: optimization reports temporal (behavioral) models as not supported. Use ClaferIDE to edit them.

### Nature

ClaferMooVisualizer is a web-based application.
Its server side (implemented with `Node.js`) processes requests, runs the chosen back-end, and passes back its output.
The client-side is implemented using `JavaScript/HTML` and handles the visualization and exploration functionality.

Contributors
------------

* [Alexandr Murashkin](https://gsd.uwaterloo.ca/amurashk.html). Original developer.
* [Kacper Bąk](https://kacper.me/). Developer. Migration to the Java compiler and solver, browser tests.
* [Eldar Khalilov](https://gsd.uwaterloo.ca/ekhalilov.html). Developer. Upgrade to 0.4.2 (replace XML with JSON, test suites).
* [Michał Antkiewicz](https://uwaterloo.ca/waterloo-intelligent-systems-engineering-lab/profiles/michal-antkiewicz). Research Engineer. Requirements, development, architecture, testing, technology transfer.
* Neil Vincent Redman. co-op student Jan-Apr 2013. Many improvements.

Installation and running
------------------------

### Dependencies for running

* [Java](https://adoptium.net/) 21 or later
* [Clafer Tools](https://wiselab.uwaterloo.ca/clafer-tools-binary-distributions) 0.7.1: `claferc` and `clafersg`
  * can be from the binary distribution
* [Node.js](https://nodejs.org/), tested with v26
* Backends' dependencies must be satisfied. See the backend installation steps below.

### Installation

**Core**

1. Download (`git clone`) [ClaferMooVisualizer](https://github.com/gsdlab/ClaferMooVisualizer) to some directory `<target directory>`
2. Go to `<target directory>/ClaferMooVisualizer` and execute

```
git submodule init
git submodule update
```

This will install the platform.

After switching to another branch or release tag, execute `git submodule update` again.


3. Go to `<target directory>/ClaferMooVisualizer/Server` and execute

`npm install`

This will download all the required `Node.js` modules.

4. Install the backends `claferc`, `clafersg` into some location `<bin>` found on `PATH`. The backends in `Server/Backends/backends.json` run them from `PATH`.

The fastest way is to unzip a binary distribution into the folder `<bin>`.

See [Installing Backends](https://github.com/gsdlab/ClaferToolsUICommonPlatform#backends) for detailed steps.

### Settings

1. Make sure the port `8092` is free, or change the value of the key `port` in `Server/config.json`:
`"port" = "8092"` to any free one.

Optional limits and settings in `Server/config.json`:

* `allowedModelURLs`: prefixes of the URLs from which models can be opened with `?claferFileURL=...`, for example the ClaferWiki URL `http://<wiki host>:<wiki port>/clafer/`; opening models from URLs is disabled when the list is empty
* `maxSessions` (default 50): the maximum number of concurrent sessions
* `maxUploadSize` (default 16 MB): the maximum size of a submitted model or instance data
* `uploadsPerMinute` (30), `commandsPerMinute` (300), `pollsPerMinute` (600): rate limits per client IP address
* `trustProxy`: Express's `trust proxy` setting when running behind a reverse proxy (e.g., `"loopback"` or `1`), so that the rate limits apply per client

The environment variables `ALLOWED_MODEL_URLS` (URL prefixes separated by spaces) and `TRUST_PROXY` override `allowedModelURLs` and `trustProxy`, e.g., when running in a container.

All URLs of the tool are relative, so a reverse proxy can serve it under a path, e.g., with Apache: `ProxyPass /clafervisualizer/ http://127.0.0.1:8092/` and `RedirectMatch ^/clafervisualizer$ /clafervisualizer/` (the trailing slash is needed, otherwise the page's URLs would resolve against the server's root).

A model can import other models with `//# OPTIONS --import=...` (Clafer 0.5.4). Since a submitted model may come from anyone, the tool restricts its imports: only `.cfr` files: local files only from the tool's `Examples` folder (`--import=Examples/<file>.cfr`), and URLs only from public addresses and not served as web pages (e.g., `--import=https://example.org/models/design-space.cfr`). A model opened with `?claferFileURL=` imports relative to its URL, so a model next to it on the same server can be imported by its name; a server on a private address (e.g., a wiki on `localhost`) cannot serve imports. The buttons **URL** and **import** next to the example selector copy the selected example's URL (`<tool URL>/Examples/<file>.cfr`) and the line `//# OPTIONS --import=Examples/<file>.cfr`.

2. Make sure `claferc`, `clafersg`, `node`, and `java` are in `PATH` environment variables, so they can be executed without any path prefixes.

3. Running the following commands should produce the following results or later version:

`claferc --version`

> `claferc v0.7.1`

`clafersg --version`

> `clafersg v0.7.1.2027-01-01`

`java -version`

> `openjdk version "21"`

`node -v`

> `v26.11.1`

4. Make sure `uploads` folder is accessible for writing, since temporary files will be stored there.

5. If you use Shell scipts (`.sh`) for running, make sure the scripts have `Execute` permissions.

### Running

* To run the server in a standard mode, execute

`cd <target directory>/ClaferMooVisualizer/Server/`

`node ClaferMooVisualizer.js`

* If you use `Node Supervisor` under Linux, you can execute

```sh
cd <target directory>/ClaferMooVisualizer/Server/commons
chmod +x start.sh
./start.sh
```

Then you can go to any browser and type `http://localhost:[port]/` and open any Clafer file with objectives in it.

### Trying an Example

* Choose `Mobile Phone Example (2 objectives)` example in the dropdown box in the upper-left corner of the tool window.
* Press `Optimize` button right in the front of the drop down list.
* The views will be populated with generated optimal instances.

### Important: Branches must correspond

All related projects are following the *simultaneous release model*.
Releases are tagged with the same version number in the repositories of all the tools, and the branch `master`
contains the latest release and the changes made since.
When building the tools, check out the same release tag in all the repositories, or `master` in all of them.
The releases are guaranteed to work well together.

Need help?
==========

* Visit [language's website](http://clafer.org).
* Report issues to [issue tracker](https://github.com/gsdlab/ClaferMooVisualizer/issues)

### Java compiler (0.6.1)

The server uses `claferc` from the Clafer Tools 0.7.1 Java bundle for compilation and its startup version check. Update submodules together with the application and put the tools on `PATH`. For an older Haskell compiler, set `"compiler": "clafer"` in `Server/config.json`.

The `clafersg` backend reads `.cfr` directly, so it requires no generated JavaScript. Optional `claferIG` backends retain their existing installation requirements.


### Java server smoke coverage

The smoke suite starts the real Express server, Java compiler and optimizer, and Chromium browser. It checks compilation formats, Pareto points, imported models, cache hits, invalidation and bypass, quality filters, linked variant selection, exports and instance reimport, and recovery from invalid or unsatisfiable input. Temporal input is checked against the application's existing restriction; optional legacy backends are outside this Java workflow.

Install Java 21+, Node 24+ and Graphviz, and keep the `claferc` and `clafersg` launchers with their companion jars. From `Server`, run `npm ci` and `npx playwright install --with-deps chromium`, then `CLAFER_TOOLS=/path/to/java-tools npm run test:smoke`. `npm test` runs the shared platform tests. CI runs `npm test` on every pull request; the smoke suite runs in the integration CI of the `clafer-tools` repository, with the Java tools at the revision its submodule pointers name.

CI builds a pinned Java toolchain. The server's isolated command path contains a tested Haskell-compiler trap; any attempt to use it fails the test. Browser traces, screenshots and server logs are retained for diagnosis. Update the workflow's Java revision deliberately when testing a newer toolchain.

### Instance data compatibility

Generate new instance uploads with `clafersg --json` (add `--moo` for optimal
variants). JSON format 2 carries `declarationUid` separately from the displayed
instance ID, so inherited features and objectives remain associated with the
correct declarations. The updated application also accepts legacy JSON and
legacy instance text. New human-readable short-name text is for display; use
JSON when saving instances for upload.
