# pixel-office

[berzileux.space](https://berzileux.space): an office where every employee is a project I shipped. Click an agent to open its card, then visit the live site or the source.

- `/` is the 3D office (three.js, KayKit characters), the default
- `/2d/` is the pixel-art office (plain canvas, no dependencies)
- Both read the same `agents.json`. Browsers without WebGL are sent to `/2d/` automatically.

## Run locally

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

Opening `index.html` straight from disk does not work: browsers block module scripts and `fetch` on `file://`.

## Add an agent

Append one object to `agents` in `agents.json`. Only `id` and `name` are required.

```json
{
  "id": "my-project",
  "name": "My Project",
  "role": "One-line role",
  "description": "Up to 280 characters.",
  "url": "https://my-project.berzileux.space/",
  "repo": "https://github.com/berzileux/my-project",
  "stack": ["Go", "React"],
  "status": "live",
  "cta": "Open live site",
  "quotes": ["Shown in speech bubbles."],
  "speed": 1,
  "desk": 3,

  "model": "Mage",
  "hide": ["Hat"],
  "hold": "wand",
  "tint": "#3b82f6",

  "look": { "hairStyle": "short", "shirt": "#3b82f6", "hair": "#1b1b1b", "skin": "#e0ac69", "pants": "#334155", "accessory": "glasses", "accent": "#ef4444" }
}
```

| Field | Used by | Values |
|---|---|---|
| `status` | both | `live`, `wip`, `archived` |
| `cta` | both | Label of the main button. Default "Open live site". |
| `desk` | both | 0 to 14. Unset agents fill free desks in order; past 15 they wander. |
| `model` | 3D | `Knight`, `Barbarian`, `Mage`, `Ranger`, `Rogue`, `Rogue_Hooded`, `Skeleton_Minion`, `Skeleton_Warrior`, `Skeleton_Mage`, `Skeleton_Rogue`. Default: picked from `id`. |
| `hide` | 3D | Hides character parts whose name contains the word: `Hat`, `Helmet`, `HelmetVisor`, `Cape`, `Cloak`, `Hood`, `Quiver`, `Mask`, `BearHat`. |
| `hold` | 3D | `mug_full`, `mug_empty`, `spellbook_open`, `spellbook_closed`, `wand`, `staff`, `sword_1handed`, `dagger`, `axe_1handed`, `shield_round`, `crossbow_1handed`, `bow`, `smokebomb`, `Skeleton_Staff`, `Skeleton_Blade`, `Skeleton_Axe`, `Skeleton_Crossbow`, `Skeleton_Shield_Small_A` |
| `tint` | 3D | Hex colour applied to the body. |
| `look` | 2D | All optional. `hairStyle`: `short`, `long`, `bun`, `spiky`, `bald`, `cap`. `accessory`: `none`, `glasses`, `headset`. Colours as `#rrggbb`. |

`site.clickBehavior` is `"card"` (default) or `"direct"` (click goes straight to the site).

Only `http(s)` URLs are accepted, and all config text is rendered as text, never HTML.

The 2D page carries a copy of the config as a fallback. If you edit `agents.json`, the live site uses the file; the copy only matters if the fetch fails.

## Layout

```
index.html, js/office3d.js     3D office (home page)
2d/index.html, js/office2d.js  2D office
agents.json                    the roster, shared by both
assets/                        KayKit characters, animations, props
vendor/                        three.js 0.170.0 (bundled, no CDN)
Dockerfile, deploy/            nginx (non-root, port 8080), cache and security headers
cloudbuild.yaml                build, push, deploy to Cloud Run
```

No inline scripts, so the Content-Security-Policy is `script-src 'self'`. Keep it that way: new code goes in a `.js` file, not a `<script>` block.

## Deploy (GCP Cloud Run, us-central1)

One-time setup:

```bash
PROJECT=<project>; REGION=us-central1
gcloud artifacts repositories create cloud-run-source-deploy \
  --repository-format=docker --location=$REGION --project=$PROJECT   # skip if it exists
# Keep only the 3 newest pixel-office images (other services in this repo are untouched)
cat > /tmp/policy.json <<'JSON'
[{"name":"keep-3-pixel-office","action":{"type":"Keep"},
  "mostRecentVersions":{"packageNamePrefixes":["pixel-office"],"keepCount":3}},
 {"name":"delete-old-pixel-office","action":{"type":"Delete"},
  "condition":{"tagState":"any","packageNamePrefixes":["pixel-office"]}}]
JSON
gcloud artifacts repositories set-cleanup-policies cloud-run-source-deploy \
  --location=$REGION --project=$PROJECT --policy=/tmp/policy.json --dry-run   # check, then --no-dry-run
```

Create a Cloud Build trigger on push to `main` using `cloudbuild.yaml`. Its service account needs `roles/run.admin`, `roles/iam.serviceAccountUser` and `roles/artifactregistry.writer`. Or deploy by hand:

```bash
gcloud builds submit --config cloudbuild.yaml .
```

### berzileux.space (apex domain)

```bash
gcloud beta run domain-mappings create --service pixel-office \
  --domain berzileux.space --region us-central1
gcloud beta run domain-mappings describe --domain berzileux.space --region us-central1
```

Add the A and AAAA records it lists in Cloudflare at `@`, **DNS only** (grey cloud). A CNAME does not work at the apex for this. For `www`, add a Cloudflare redirect rule to `https://berzileux.space`, or map it separately with a CNAME to `ghs.googlehosted.com`.

## Credits

- Characters and animations: [KayKit Adventurers](https://kaylousberg.com) by Kay Lousberg, CC0 (`assets/LICENSE-KayKit.txt`)
- Skeleton characters: [KayKit Skeletons](https://kaylousberg.com) by Kay Lousberg, CC0 (`assets/LICENSE-KayKit-Skeletons.txt`)
- three.js 0.170.0, MIT (`vendor/LICENSE-three.txt`)
