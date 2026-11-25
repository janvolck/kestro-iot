#!/usr/bin/env bash
set -euo pipefail

usage() {
    printf 'Usage: %s <user>@<ip-or-hostname>\n' "${0##*/}" >&2
}

if (($# != 1)); then
    usage
    exit 2
fi

target_arg=$1
if [[ $target_arg != *@* ]]; then
    usage
    exit 2
fi

user=${target_arg%%@*}
host=${target_arg#*@}
if [[ ! $user =~ ^[a-zA-Z_][a-zA-Z0-9_.-]*\$?$ ||
      ! $host =~ ^[a-zA-Z0-9.-]+$ ]]; then
    usage
    exit 2
fi

target="${user}@${host}"
workspace_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)

for command_name in ssh dpipe; do
    if ! command -v "$command_name" >/dev/null 2>&1; then
        printf 'Error: required command not found: %s\n' "$command_name" >&2
        exit 1
    fi
done

sftp_server=
for candidate in \
    "$(command -v sftp-server 2>/dev/null || true)" \
    /usr/lib/openssh/sftp-server \
    /usr/lib/ssh/sftp-server
do
    if [[ -n $candidate && -x $candidate ]]; then
        sftp_server=$candidate
        break
    fi
done

if [[ -z $sftp_server ]]; then
    printf 'Error: could not find the local sftp-server executable\n' >&2
    exit 1
fi

remote_mountpoint=$(ssh "$target" '
command -v sshfs >/dev/null 2>&1 || {
    printf "Error: sshfs is required on the target host\n" >&2
    exit 127
}
case "$HOME" in
    /*) ;;
    *)
        printf "Error: could not determine the target user home directory\n" >&2
        exit 1
        ;;
esac
mountpoint="${HOME%/}/host"
mkdir -p "$mountpoint" || exit
test -w "$mountpoint" || {
    printf "Error: %s must be writable by the SSH user\n" "$mountpoint" >&2
    exit 1
}
printf "%s\n" "$mountpoint"
')

if [[ -z $remote_mountpoint || $remote_mountpoint != /* || $remote_mountpoint == *$'\n'* ]]; then
    printf 'Error: invalid mountpoint returned by the target host\n' >&2
    exit 1
fi

printf -v remote_source '%q' ":$workspace_dir"
printf -v quoted_mountpoint '%q' "$remote_mountpoint"
remote_command="sshfs $remote_source $quoted_mountpoint -o passive"

printf 'Sharing %s on %s:%s\n' "$workspace_dir" "$target" "$remote_mountpoint"
exec dpipe "$sftp_server" = ssh "$target" "$remote_command"
