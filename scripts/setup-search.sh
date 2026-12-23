#!/usr/bin/env bash
# Run with dotenv from the directory containing your Cloudflare credentials.
set -euo pipefail

: "${CLOUDFLARE_API_TOKEN:?Missing CLOUDFLARE_API_TOKEN}"
: "${CLOUDFLARE_ACCOUNT_ID:?Missing CLOUDFLARE_ACCOUNT_ID}"
: "${CLOUDFLARE_ZONE_ID:?Missing CLOUDFLARE_ZONE_ID}"
: "${CLOUDFLARE_ZONE:?Missing CLOUDFLARE_ZONE}"

if [[ "$CLOUDFLARE_ZONE" != adrianhall.uk ]]; then
  printf 'Expected CLOUDFLARE_ZONE=adrianhall.uk; no changes made.\n' >&2
  exit 1
fi

api=https://api.cloudflare.com/client/v4
hostname=blog.adrianhall.uk
instance_id=search-for-agents-blog-adrianhall-uk
instances="$api/accounts/$CLOUDFLARE_ACCOUNT_ID/ai-search/namespaces/default/instances"
setting="$api/zones/$CLOUDFLARE_ZONE_ID/settings/search_for_agents"
auth="Authorization: Bearer $CLOUDFLARE_API_TOKEN"

# Stop if this hostname already has a link in the default namespace.
existing=$(
  curl --silent --show-error --fail-with-body \
    --header "$auth" --get --data-urlencode "hostname=$hostname" "$instances"
) || { printf '%s\n' "$existing" >&2; exit 1; }
if ! jq -e '.success == true and .result == []' <<<"$existing" >/dev/null; then
  printf 'Could not confirm that the hostname is unlinked; no changes made.\n' >&2
  jq '{success, errors, instances: [.result[]? | {id, source, search_for_agents}]}' <<<"$existing"
  exit 1
fi

payload=$(jq -n \
  --arg id "$instance_id" \
  --arg host "$hostname" \
  --arg zone "$CLOUDFLARE_ZONE" \
  --arg zone_id "$CLOUDFLARE_ZONE_ID" \
  '{
    id: $id,
    type: "web-crawler",
    source: ("https://" + $host),
    source_params: {web_crawler: {parse_type: "discover"}},
    sync_interval: 86400,
    search_for_agents: {
      zone_id: $zone_id,
      zone_name: $zone,
      hostname: $host
    }
  }')

patch_response=$(
  curl --silent --show-error --fail-with-body \
    --header "$auth" --request PATCH --json '{"value":"on"}' "$setting"
) || { printf '%s\n' "$patch_response" >&2; exit 1; }
jq -e 'select(.success == true and .result.value == "on") | .result.value' <<<"$patch_response"

create_response=$(
  curl --silent --show-error --fail-with-body \
    --header "$auth" --request POST --json "$payload" "$instances"
) || { printf '%s\n' "$create_response" >&2; exit 1; }
jq -e --arg host "$hostname" \
  'select(.success == true and .result.search_for_agents.hostname == $host)
   | .result | {id, source, search_for_agents}' <<<"$create_response"
