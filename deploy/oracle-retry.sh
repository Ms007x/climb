#!/usr/bin/env bash
# Keeps asking Oracle for a free Ampere server until one is free, then prints its public IP.
# Needs ~/.oci/config (oci CLI) and ~/.ssh/oracle-climb.key.pub. Usage: bash deploy/oracle-retry.sh
set -uo pipefail
export SUPPRESS_LABEL_WARNING=True PYTHONWARNINGS=ignore
T=$(awk -F= '/^tenancy=/{print $2}' ~/.oci/config)
AD=$(oci iam availability-domain list --query 'data[0].name' --raw-output)
SUBNET=$(oci network subnet list -c "$T" --query "data[?\"display-name\"=='public subnet-climb-vcn'].id | [0]" --raw-output)
IMAGE=$(oci compute image list -c "$T" --operating-system "Canonical Ubuntu" --operating-system-version 24.04 \
  --shape VM.Standard.A1.Flex --sort-by TIMECREATED --limit 1 --query 'data[0].id' --raw-output)
wait=60
while :; do
  # Never make a second server if an earlier try went through.
  live=$(oci compute instance list -c "$T" --display-name climb-personal \
    --query "data[?\"lifecycle-state\"!='TERMINATED'].id | [0]" --raw-output 2>/dev/null)
  if [ -n "$live" ] && [ "$live" != "null" ]; then id=$live; break; fi
  # One size per round, taking turns: two launches back to back get throttled.
  n=$(( ${n:-0} + 1 ))
  for size in $([ $((n % 2)) = 1 ] && echo "1:6" || echo "2:12"); do
    set -- ${size/:/ }
    out=$(oci compute instance launch -c "$T" --availability-domain "$AD" --subnet-id "$SUBNET" --image-id "$IMAGE" \
      --display-name climb-personal --shape VM.Standard.A1.Flex --shape-config "{\"ocpus\":$1,\"memoryInGBs\":$2}" \
      --assign-public-ip true --ssh-authorized-keys-file ~/.ssh/oracle-climb.key.pub --query 'data.id' --raw-output 2>&1)
    if [[ $out == ocid1.instance* ]]; then id=$out; echo "$(date +%T) got $1 OCPU / $2 GB"; break 2; fi
    if grep -qi 'capacity' <<<"$out"; then echo "$(date +%T) no room for $1 OCPU / $2 GB"
    elif grep -qiE 'TooManyRequests|timed out|InternalError|ServiceUnavailable' <<<"$out"; then echo "$(date +%T) slowed down by Oracle"; wait=180; n=$((n - 1))  # retry the same size
    else echo "$(date +%T) stopped, unexpected error:"; echo "$out" | tail -5; exit 1; fi
  done
  sleep "$wait"; wait=60
done
echo "Waiting for it to start..."
oci compute instance get --instance-id "$id" --wait-for-state RUNNING >/dev/null 2>&1
ip=$(oci compute instance list-vnics --instance-id "$id" --query 'data[0]."public-ip"' --raw-output)
echo "READY public IP: $ip"
