#!/usr/bin/env bash
# PageLet installer.
#
#   curl -fsSL https://raw.githubusercontent.com/CH4M0D/pagelet/main/install.sh -o install.sh
#   sudo bash install.sh
#
# (Not "curl … | sudo bash": on current Ubuntu, sudo then runs the script in
# the background, where it can't ask questions. That form works only with
# --yes and every answer given as options.)
#
# Checks the server, installs Docker if needed, asks four questions, and
# starts PageLet in /opt/pagelet with automatic HTTPS. Safe to run again:
# on a server that already has PageLet it offers repair, new settings or an
# update. Run with --help for the options.

set -Eeuo pipefail

INSTALLER_VERSION="0.1.0"
REPO="CH4M0D/pagelet"
IMAGE="${PAGELET_IMAGE:-ghcr.io/ch4m0d/pagelet}"
PAGELET_DIR="${PAGELET_DIR:-/opt/pagelet}"
ENV_FILE="$PAGELET_DIR/.env"
HEALTH_TIMEOUT="${PAGELET_HEALTH_TIMEOUT:-120}"
MIN_DISK_GB=5
APP_UID=1000
DOCS="https://github.com/$REPO/blob/main/docs"

# --- Options ------------------------------------------------------------------

OPT_DOMAIN='' OPT_DOMAIN_SET=0 OPT_IP='' OPT_EMAIL='' OPT_YES=0 OPT_FIREWALL='' OPT_BACKUPS='' OPT_VERSION=''

usage() {
  cat <<EOF
PageLet installer $INSTALLER_VERSION

Usage: sudo bash install.sh [options]

  --domain NAME      Your domain, e.g. docs.example.com (empty: use the server's IP, no HTTPS)
  --email ADDRESS    For Let's Encrypt certificate notices
  --yes              Accept every default without asking (and stop instead of waiting for DNS)
  --no-firewall      Don't turn on the firewall
  --no-backups       Don't make daily backups (they can be turned on later in the admin)
  --ip ADDRESS       Without a domain: the address people open the site with (default: found by itself)
  --version X.Y.Z    Install this version instead of the newest
  --help             This help

Example without questions:
  curl -fsSL https://raw.githubusercontent.com/$REPO/main/install.sh | sudo bash -s -- --domain docs.example.com --email you@example.com --yes
EOF
}

while (($#)); do
  case $1 in
    --domain) OPT_DOMAIN=${2:-}; OPT_DOMAIN_SET=1; shift ;;
    --domain=*) OPT_DOMAIN=${1#*=}; OPT_DOMAIN_SET=1 ;;
    --email) OPT_EMAIL=${2:-}; shift ;;
    --email=*) OPT_EMAIL=${1#*=} ;;
    --yes | -y) OPT_YES=1 ;;
    --no-firewall) OPT_FIREWALL=n ;;
    --no-backups) OPT_BACKUPS=n ;;
    --ip) OPT_IP=${2:-}; shift ;;
    --ip=*) OPT_IP=${1#*=} ;;
    --version) OPT_VERSION=${2:-}; shift ;;
    --version=*) OPT_VERSION=${1#*=} ;;
    --help | -h) usage; exit 0 ;;
    *) printf 'Unknown option: %s\n\n' "$1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done
OPT_VERSION=${OPT_VERSION#v}

# --- Output -------------------------------------------------------------------

if [[ -t 1 ]]; then
  GREEN=$'\e[32m' RED=$'\e[31m' YELLOW=$'\e[33m' BOLD=$'\e[1m' DIM=$'\e[2m' RESET=$'\e[0m'
else
  GREEN='' RED='' YELLOW='' BOLD='' DIM='' RESET=''
fi

ok() { printf '  %s✓%s %s\n' "$GREEN" "$RESET" "$*"; }
warn() { printf '  %s!%s %s\n' "$YELLOW" "$RESET" "$*"; }
fail() { printf '  %s✗%s %s\n' "$RED" "$RESET" "$*" >&2; }
say() { printf '    %s\n' "$@"; }
title() { printf '\n%s%s%s\n' "$BOLD" "$*" "$RESET"; }

die() {
  fail "$1"
  shift
  local line
  for line in "$@"; do printf '    %s\n' "$line" >&2; done
  printf '\n' >&2
  exit 1
}

# Something we ran failed without a message of its own.
on_error() {
  local code=$? line=$1
  fail "Something unexpected went wrong (line $line, exit code $code)."
  say "Running the installer again is safe: it picks up where it stopped." \
    "If it keeps happening, please open an issue: https://github.com/$REPO/issues"
  exit "$code"
}
trap 'on_error $LINENO' ERR

# Questions read from the terminal even when the script itself comes from a pipe.
TTY=''
if [[ -r /dev/tty ]] && (: </dev/tty) 2>/dev/null; then TTY=/dev/tty; fi

# Piped into sudo ("curl … | sudo bash"), the script runs in the background of
# sudo's terminal: asking a question would stop it for good, and Ctrl+C can't
# reach it. /proc/self/stat tells: our process group vs the terminal's.
in_background() {
  local stat fields
  stat=$(</proc/$$/stat) || return 1
  # After "(name) ": state ppid pgrp session tty_nr tpgid
  read -r -a fields <<<"${stat##*) }"
  [[ -n ${fields[5]:-} && ${fields[5]} != -1 && ${fields[5]} != "${fields[2]:-}" ]]
}

need_tty() {
  if [[ $OPT_YES != 1 && -n $TTY ]] && in_background; then
    die "The installer can't ask its questions when it is piped into sudo: it would stop and not respond." \
      "Download it first, then run it (add any options after install.sh):" \
      "  curl -fsSL https://raw.githubusercontent.com/$REPO/main/install.sh -o install.sh" \
      "  sudo bash install.sh" \
      "Or give every answer as options and add --yes (see --help)."
  fi
  [[ $OPT_YES == 1 || -n $TTY ]] && return 0
  die "The installer needs to ask a few questions, but there is no terminal to ask them in." \
    "Give the answers as options instead, for example:" \
    "  sudo bash install.sh --domain docs.example.com --email you@example.com --yes" \
    "Run it with --help for every option."
}

ask_yes_no() {
  local question=$1 default=$2 hint answer
  if [[ $default == y ]]; then hint='[Y/n]'; else hint='[y/N]'; fi
  if [[ $OPT_YES == 1 ]]; then
    [[ $default == y ]]
    return
  fi
  printf '\n  %s?%s %s %s ' "$BOLD" "$RESET" "$question" "$hint"
  read -r answer <"$TTY" || answer=''
  answer=${answer,,}
  [[ -z $answer ]] && answer=$default
  [[ $answer == y || $answer == yes ]]
}

# ask_text "Question" "hint line" default → prints the answer
ask_text() {
  local question=$1 hint=$2 default=$3 answer
  printf '\n  %s?%s %s\n' "$BOLD" "$RESET" "$question" >&2
  [[ -n $hint ]] && printf '    %s\n' "$hint" >&2
  if [[ -n $default ]]; then printf '    > [%s] ' "$default" >&2; else printf '    > ' >&2; fi
  read -r answer <"$TTY" || answer=''
  printf '%s' "${answer:-$default}"
}

# ask_choice "Question" option1 option2 ... → prints the number picked (1 = default)
ask_choice() {
  local question=$1 answer i=1 option
  shift
  printf '\n  %s?%s %s\n' "$BOLD" "$RESET" "$question" >&2
  for option in "$@"; do
    if ((i == 1)); then
      printf '      %d) %s   %s[default]%s\n' "$i" "$option" "$DIM" "$RESET" >&2
    else
      printf '      %d) %s\n' "$i" "$option" >&2
    fi
    i=$((i + 1))
  done
  printf '    > ' >&2
  read -r answer <"$TTY" || answer=''
  [[ $answer =~ ^[0-9]+$ ]] && ((answer >= 1 && answer <= $#)) || answer=1
  printf '%s' "$answer"
}

env_get() {
  local key=$1 line
  line=$(grep -E "^${key}=" "$ENV_FILE" 2>/dev/null | tail -n 1) || true
  printf '%s' "${line#*=}"
}

compose() {
  docker compose --project-directory "$PAGELET_DIR" -f "$PAGELET_DIR/docker-compose.yml" --env-file "$ENV_FILE" "$@"
}

# random_hex BYTES: that many random bytes, as hex.
random_hex() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }

# --- Checks -------------------------------------------------------------------

OS_NAME='' ARCH=''

check_root() {
  [[ $EUID -eq 0 ]] || die "This script must be run as root." \
    "To fix it: run the same command again with sudo in front, as shown in the guide."
  ok "Running as root"
}

check_os() {
  local id='' version='' pretty=''
  if [[ -r /etc/os-release ]]; then
    # shellcheck disable=SC1091
    id=$(. /etc/os-release && printf '%s' "${ID:-}")
    # shellcheck disable=SC1091
    version=$(. /etc/os-release && printf '%s' "${VERSION_ID:-}")
    # shellcheck disable=SC1091
    pretty=$(. /etc/os-release && printf '%s' "${PRETTY_NAME:-$ID}")
  fi
  case "$id:$version" in
    ubuntu:22.04 | ubuntu:24.04 | ubuntu:26.04 | debian:12 | debian:13) ;;
    *)
      die "This system (${pretty:-unknown}) isn't supported." \
        "PageLet supports Ubuntu 22.04, 24.04 and 26.04, and Debian 12 and 13." \
        "Most hosting providers let you reinstall the server with Ubuntu 24.04 in a few clicks."
      ;;
  esac
  case $(uname -m) in
    x86_64 | amd64) ARCH=amd64 ;;
    aarch64 | arm64) ARCH=arm64 ;;
    *) die "This processor ($(uname -m)) isn't supported." "PageLet runs on 64-bit Intel/AMD (amd64) and ARM (arm64) servers." ;;
  esac
  OS_NAME="${pretty%% LTS*}"
  ok "$OS_NAME ($ARCH)"
}

check_memory() {
  local mem_kb swap_kb mem_gb
  mem_kb=$(awk '/^MemTotal:/ { print $2 }' /proc/meminfo)
  swap_kb=$(awk '/^SwapTotal:/ { print $2 }' /proc/meminfo)
  mem_gb=$(awk -v kb="$mem_kb" 'BEGIN { printf "%.1f", kb / 1048576 }')
  if ((mem_kb < 900000)); then
    die "This server has only $mem_gb GB of memory. PageLet needs at least 1 GB." \
      "To fix it: choose a larger server size in your hosting provider's control panel."
  fi
  ok "Memory: $mem_gb GB"
  if ((mem_kb < 1900000 && swap_kb == 0)); then
    warn "Your server has less than 2 GB of memory and no swap space."
    say "Swap lets the server use disk space when memory runs out, which prevents crashes."
    if ask_yes_no "Create a 2 GB swap file now?" y; then
      create_swap
      ok "Swap file created (2 GB)"
    fi
  fi
}

create_swap() {
  [[ -e /swapfile ]] && die "A file called /swapfile already exists but isn't in use." \
    "To fix it: turn it on with   sudo swapon /swapfile   or remove it, then run the installer again."
  fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || printf '/swapfile none swap sw 0 0\n' >>/etc/fstab
}

check_disk() {
  local free_gb
  mkdir -p "$(dirname "$PAGELET_DIR")"
  free_gb=$(df -BG --output=avail "$(dirname "$PAGELET_DIR")" | tail -n 1 | tr -dc '0-9')
  if ((free_gb < MIN_DISK_GB)); then
    die "Only $free_gb GB of disk space is free. PageLet needs at least $MIN_DISK_GB GB." \
      "To fix it: delete unused files, or resize the disk in your hosting provider's control panel."
  fi
  ok "Disk space: $free_gb GB free"
}

# Who listens on a port, unless it's PageLet's own web server.
port_user() {
  local port=$1 line
  line=$(ss -Hltnp "sport = :$port" 2>/dev/null | head -n 1) || true
  [[ -z $line ]] && return 0
  if [[ $line == *docker-proxy* ]] && [[ -n $(docker ps -q --filter name=pagelet-caddy 2>/dev/null) ]]; then
    return 0
  fi
  local name
  name=$(sed -nE 's/.*users:\(\("([^"]+)".*/\1/p' <<<"$line")
  printf '%s' "${name:-another program}"
}

check_ports() {
  local port user
  for port in 80 443; do
    user=$(port_user "$port")
    if [[ -n $user ]]; then
      die "Port $port is already in use by \"$user\"." \
        "PageLet needs ports 80 and 443 to get a free HTTPS certificate." \
        "To fix it: stop the other web server with   sudo systemctl disable --now $user" \
        "Already using $user on purpose? See: $DOCS/reverse-proxy.md"
    fi
  done
  ok "Ports 80 and 443 are free"
}

check_internet() {
  # Any HTTP answer will do: GitHub can say 403 when it rate-limits an address.
  curl -sS --max-time 15 -o /dev/null https://api.github.com 2>/dev/null ||
    die "This server can't reach the internet (api.github.com didn't answer)." \
      "PageLet needs to download itself and Docker." \
      "To fix it: check the server's network settings or firewall at your hosting provider, then run the installer again."
  ok "Internet connection works"
}

# --- Docker -------------------------------------------------------------------

install_docker() {
  title "Installing Docker"
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    ok "Docker is already installed ($(docker version --format '{{.Server.Version}}' 2>/dev/null || echo 'version unknown'))"
  else
    ok "Docker is not installed yet, installing it from docker.com (about 1 minute)"
    local script
    script=$(mktemp)
    curl -fsSL --max-time 60 https://get.docker.com -o "$script" ||
      die "Couldn't download the Docker installer from get.docker.com." "Check the internet connection and run the installer again."
    sh "$script" >/tmp/pagelet-docker-install.log 2>&1 ||
      die "Installing Docker didn't work." "The details are in /tmp/pagelet-docker-install.log." \
        "Docker's own guide: https://docs.docker.com/engine/install/"
    rm -f "$script"
    ok "Docker $(docker version --format '{{.Server.Version}}' 2>/dev/null) installed"
  fi
  systemctl enable --now docker >/dev/null 2>&1 || true
  docker info >/dev/null 2>&1 || die "Docker is installed but not running." "To fix it:   sudo systemctl restart docker   then run the installer again."
}

# --- Questions ------------------------------------------------------------------

DOMAIN='' EMAIL='' FIREWALL='' BACKUPS='' SERVER_IP=''

valid_domain() { [[ $1 =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]]; }
valid_email() { [[ $1 =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]]; }

clean_domain() {
  local d=${1,,}
  d=${d#http://}
  d=${d#https://}
  d=${d%%/*}
  printf '%s' "$d"
}

server_ip() {
  local ip
  ip=$(curl -4 -fsS --max-time 10 https://api.ipify.org 2>/dev/null || curl -4 -fsS --max-time 10 https://icanhazip.com 2>/dev/null || true)
  ip=$(tr -d '[:space:]' <<<"$ip")
  [[ $ip =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || ip=$(hostname -I 2>/dev/null | awk '{ print $1 }')
  printf '%s' "$ip"
}

ask_questions() {
  local default_domain=${1:-} default_email=${2:-} default_firewall=${3:-y} default_backups=${4:-y}
  title "A few questions"

  if ((OPT_DOMAIN_SET)); then
    DOMAIN=$(clean_domain "$OPT_DOMAIN")
  elif [[ $OPT_YES == 1 ]]; then
    DOMAIN=$default_domain
  else
    DOMAIN=$(clean_domain "$(ask_text 'Your domain name (for example docs.example.com)' \
      "Leave it empty to test with this server's IP address instead." "$default_domain")")
  fi
  while [[ -n $DOMAIN ]] && ! valid_domain "$DOMAIN"; do
    [[ $OPT_YES == 1 ]] && die "\"$DOMAIN\" doesn't look like a domain name." "It should look like docs.example.com, without https:// or a path."
    fail "\"$DOMAIN\" doesn't look like a domain name. It should look like docs.example.com."
    DOMAIN=$(clean_domain "$(ask_text 'Your domain name' '' '')")
  done

  if [[ -n $DOMAIN ]]; then
    EMAIL=${OPT_EMAIL:-}
    if [[ -z $EMAIL && $OPT_YES == 1 ]]; then EMAIL=$default_email; fi
    while ! valid_email "$EMAIL"; do
      [[ $OPT_YES == 1 ]] && die "An email address is needed for the HTTPS certificate." "Add it with   --email you@example.com"
      [[ -n $EMAIL ]] && fail "\"$EMAIL\" doesn't look like an email address."
      EMAIL=$(ask_text 'Your email address' "Only used by Let's Encrypt to warn you if your HTTPS certificate has a problem." "$default_email")
    done
  else
    choose_ip
    warn "No domain given. Your site will be at http://${SERVER_IP:-this-server} without HTTPS."
    say "This is fine for trying PageLet out, but don't use it for a real site:" \
      "passwords would travel unencrypted. You can add a domain later with" \
      "  sudo pagelet domain docs.example.com"
    # --yes without --domain means "use the IP" on purpose.
    if [[ $OPT_YES != 1 ]] && ! ask_yes_no "Continue without a domain?" n; then
      say "Run the installer again when your domain is ready."
      exit 0
    fi
  fi

  if [[ -n $OPT_FIREWALL ]]; then
    FIREWALL=$OPT_FIREWALL
  elif ask_yes_no "Turn on the firewall? It will allow SSH, HTTP and HTTPS and block everything else." "$default_firewall"; then
    FIREWALL=y
  else
    FIREWALL=n
  fi

  if [[ -n $OPT_BACKUPS ]]; then
    BACKUPS=$OPT_BACKUPS
  elif ask_yes_no "Make a backup automatically every day? (14 are kept)" "$default_backups"; then
    BACKUPS=y
  else
    BACKUPS=n
  fi
}

# The addresses on this server's own network interfaces.
local_ips() { hostname -I 2>/dev/null | tr ' ' '\n' | grep -E '^[0-9]+(\.[0-9]+){3}$' || true; }

# Without a domain, the site's address is an IP. Behind a router or cloud NAT
# the public IP isn't on this server, so ask which one people will use: forms
# only work when the browser's address matches it.
choose_ip() {
  if [[ -n $OPT_IP ]]; then
    SERVER_IP=$OPT_IP
    return 0
  fi
  local public local_ip choice
  public=$(server_ip)
  local_ip=$(local_ips | head -n 1)
  SERVER_IP=${public:-$local_ip}
  if [[ -z $public || -z $local_ip ]] || grep -qxF "$public" <<<"$(local_ips)"; then
    return 0
  fi
  [[ $OPT_YES == 1 ]] && return 0
  choice=$(ask_choice "This server is behind a router or NAT. Which address will you open the site with?" \
    "$public   (the public address: needs ports 80 and 443 to reach this server)" \
    "$local_ip   (this server's address on its own network, for example a VM at home)")
  [[ $choice == 2 ]] && SERVER_IP=$local_ip
  return 0
}

check_dns() {
  [[ -z $DOMAIN ]] && return 0
  title "Checking your domain"
  SERVER_IP=$(server_ip)
  local points choice
  while :; do
    points=$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk '{ print $1; exit }') || true
    if [[ -n $SERVER_IP && $points == "$SERVER_IP" ]]; then
      ok "$DOMAIN points to this server ($SERVER_IP)"
      return 0
    fi
    if [[ -z $SERVER_IP ]]; then
      warn "Couldn't find this server's public IP address, so the domain wasn't checked."
      return 0
    fi
    fail "$DOMAIN doesn't point to this server yet."
    printf '        It points to:    %s\n' "${points:-nothing yet}" >&2
    printf '        This server is:  %s\n\n' "$SERVER_IP" >&2
    local name=${DOMAIN%%.*}
    [[ $DOMAIN == *.*.* ]] || name='@'
    say "To fix it, open your domain's DNS settings (at the company where you bought the" \
      "domain) and add this record:" "" \
      "  Type   Name    Value            TTL" \
      "  A      $(printf '%-7s %-16s' "$name" "$SERVER_IP") Auto (or 300)" "" \
      "For a domain without a prefix (example.com), use @ as the Name." \
      "Changes usually work within 5–30 minutes, sometimes longer." \
      "Guide: $DOCS/dns.md"
    [[ $OPT_YES == 1 ]] && die "Stopping, because --yes doesn't wait for DNS." "Run the installer again once the record works."
    choice=$(ask_choice "What would you like to do?" \
      "Wait and check again every 30 seconds (press Ctrl+C to stop)" \
      "Continue anyway (HTTPS will start working once DNS is correct)" \
      "Quit and run the installer again later")
    case $choice in
      2) return 0 ;;
      3) exit 0 ;;
    esac
    until points=$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk '{ print $1; exit }') && [[ $points == "$SERVER_IP" ]]; do
      printf '    %sStill waiting for %s… (checking every 30 seconds)%s\r' "$DIM" "$DOMAIN" "$RESET"
      sleep 30
    done
    printf '\n'
  done
}

# --- Setting up -------------------------------------------------------------------

# Sets VERSION: the one asked for, or the newest release.
VERSION=''
resolve_version() {
  VERSION=$OPT_VERSION
  if [[ -z $VERSION ]]; then
    VERSION=$(curl -fsS --max-time 15 "https://api.github.com/repos/$REPO/releases/latest" 2>/dev/null |
      sed -nE 's/.*"tag_name": *"v?([^"]+)".*/\1/p' | head -n 1) || true
    [[ -n $VERSION ]] || die "Couldn't find the newest PageLet version on GitHub." \
      "Check the internet connection and run the installer again, or name a version with --version."
  fi
}

write_env() {
  local version=$1 app_secret setup_token public_url tmp
  app_secret=$(env_get APP_SECRET)
  setup_token=$(env_get SETUP_TOKEN)
  [[ ${#app_secret} -ge 32 ]] || app_secret=$(random_hex 32)
  # 128 bits: plenty for a one-time link, and short enough to fit the final box.
  [[ ${#setup_token} -ge 16 ]] || setup_token=$(random_hex 16)
  if [[ -n $DOMAIN ]]; then public_url="https://$DOMAIN"; else public_url="http://${SERVER_IP:-$(server_ip)}"; fi
  tmp=$(mktemp "$PAGELET_DIR/.env.XXXXXX")
  cat >"$tmp" <<EOF
# PageLet settings, written by the installer. Keep this file private: it holds
# the keys that protect your site. "sudo pagelet domain" changes the domain.
PAGELET_VERSION=$version
DOMAIN=$DOMAIN
ACME_EMAIL=$EMAIL
PUBLIC_URL=$public_url
APP_SECRET=$app_secret
SETUP_TOKEN=$setup_token
AUTO_BACKUPS=$([[ $BACKUPS == y ]] && echo true || echo false)
COMPOSE_PROFILES=caddy
EOF
  # Keep anything else someone added by hand (e.g. PAGELET_IMAGE, APP_PORT).
  if [[ -f $ENV_FILE ]]; then
    grep -vE '^(#|PAGELET_VERSION|DOMAIN|ACME_EMAIL|PUBLIC_URL|APP_SECRET|SETUP_TOKEN|AUTO_BACKUPS|COMPOSE_PROFILES)=?' "$ENV_FILE" |
      grep -E '^[A-Z_]+=' >>"$tmp" || true
  fi
  if [[ $IMAGE != ghcr.io/ch4m0d/pagelet ]] && ! grep -q '^PAGELET_IMAGE=' "$tmp"; then
    printf 'PAGELET_IMAGE=%s\n' "$IMAGE" >>"$tmp"
  fi
  chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
}

write_caddyfile() {
  local file="$PAGELET_DIR/Caddyfile"
  {
    printf '# Written by pagelet. "sudo pagelet domain" rewrites it.\n\n'
    if [[ -n $DOMAIN ]]; then
      printf '{\n\temail %s\n}\n\n' "$EMAIL"
      printf '%s {\n\tencode zstd gzip\n\treverse_proxy app:3000\n}\n' "$DOMAIN"
    else
      printf ':80 {\n\tencode zstd gzip\n\treverse_proxy app:3000\n}\n'
    fi
  } >"$file"
  chmod 644 "$file"
}

setup_firewall() {
  [[ $FIREWALL == y ]] || return 0
  if ! command -v ufw >/dev/null 2>&1; then
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq ufw >/dev/null 2>&1 ||
      die "Couldn't install the firewall (ufw)." "Run the installer again with --no-firewall to skip it."
  fi
  # Every port sshd listens on, so this session isn't cut off.
  local ports port
  ports=$(ss -Hltnp 2>/dev/null | awk '/"sshd"/ { n = split($4, a, ":"); print a[n] }' | sort -u)
  [[ -n $ports ]] || ports=22
  for port in $ports; do ufw allow "$port/tcp" >/dev/null; done
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw allow 443/udp >/dev/null
  ufw --force enable >/dev/null
  ok "Firewall on (SSH, HTTP and HTTPS allowed)"
}

# The compose file and the pagelet command come from the image itself.
install_files() {
  local ref=$1 tmp
  tmp=$(mktemp -d)
  docker run --rm --entrypoint cat "$ref" /app/deploy/docker-compose.yml >"$tmp/docker-compose.yml"
  docker run --rm --entrypoint cat "$ref" /app/cli/pagelet >"$tmp/pagelet"
  install -m 644 "$tmp/docker-compose.yml" "$PAGELET_DIR/docker-compose.yml"
  install -m 755 "$tmp/pagelet" /usr/local/bin/.pagelet.new
  mv /usr/local/bin/.pagelet.new /usr/local/bin/pagelet
  rm -rf "$tmp"
}

wait_healthy() {
  local waited=0 port answer
  port=$(env_get APP_PORT)
  while ((waited < HEALTH_TIMEOUT)); do
    answer=$(curl -fsS --max-time 5 "http://127.0.0.1:${port:-3000}/healthz" 2>/dev/null) || true
    [[ $answer == *'"ok":true'* ]] && return 0
    sleep 3
    waited=$((waited + 3))
  done
  return 1
}

wait_https() {
  [[ -n $DOMAIN ]] || return 0
  local waited=0
  while ((waited < 90)); do
    if curl -fsS --max-time 5 -o /dev/null --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/healthz" 2>/dev/null; then
      ok "HTTPS certificate ready"
      return 0
    fi
    sleep 5
    waited=$((waited + 5))
  done
  warn "HTTPS isn't ready yet. This usually means DNS isn't correct yet. It will keep trying by itself."
}

set_up() {
  local version existing=0
  [[ -f $ENV_FILE ]] && existing=1
  title "Setting up PageLet"
  mkdir -p "$PAGELET_DIR/data" "$PAGELET_DIR/backups"
  chmod 755 "$PAGELET_DIR"
  chown "$APP_UID:$APP_UID" "$PAGELET_DIR/data" "$PAGELET_DIR/backups"
  if ((existing)); then ok "Checked $PAGELET_DIR"; else ok "Created $PAGELET_DIR"; fi

  resolve_version
  version=$VERSION
  write_env "$version"
  write_caddyfile
  if ((existing)); then ok "Kept your secret keys"; else ok "Generated secure secret keys"; fi
  setup_firewall

  local ref="$IMAGE:$version"
  if ! docker image inspect "$ref" >/dev/null 2>&1; then
    docker pull -q "$ref" >/dev/null 2>&1 ||
      die "Couldn't download PageLet $version ($ref)." \
        "Check the version number and the internet connection, then run the installer again."
  fi
  install_files "$ref"
  ok "Downloaded PageLet $version"
  # "Update now" in the admin; without it, updates still work from the command line.
  /usr/local/bin/pagelet install-updater || true

  compose up -d --remove-orphans >/dev/null 2>&1 ||
    die "PageLet couldn't be started." "The details:   cd $PAGELET_DIR && sudo docker compose up -d"
  ok "Started PageLet"

  if ! wait_healthy; then
    fail "PageLet didn't start within $((HEALTH_TIMEOUT / 60)) minutes."
    say "Here are the last lines of its log:"
    compose logs --no-log-prefix --tail 15 app 2>&1 | sed 's/^/      /' >&2 || true
    say "To try again:          sudo pagelet restart" \
      "To get help, open an issue and paste the output of:   sudo pagelet status"
    exit 1
  fi
  ok "Your site is running"
  wait_https
}

repeat() {
  local out='' i
  for ((i = 0; i < $2; i++)); do out+=$1; done
  printf '%s' "$out"
}

final_box() {
  local url setup_link line width=72 port plain
  url=$(env_get PUBLIC_URL)
  port=$(env_get APP_PORT)
  setup_link="$url/setup?token=$(env_get SETUP_TOKEN)"
  local lines=(
    "${GREEN}✓${RESET} PageLet is installed"
    ""
    "Your site:   $url"
    ""
  )
  if curl -s -o /dev/null --max-time 5 -w '%{redirect_url}' "http://127.0.0.1:${port:-3000}/" 2>/dev/null | grep -q '/setup'; then
    lines+=(
      "Next, open this link to finish setup in your browser."
      "It works once, and only for you:"
      "$setup_link"
      ""
    )
  fi
  lines+=(
    "Your data:      $PAGELET_DIR/data"
    "Your backups:   $PAGELET_DIR/backups"
    ""
    "Useful commands:"
    "  sudo pagelet status    is everything OK?"
    "  sudo pagelet update    install the newest version safely"
    "  sudo pagelet help      all commands, explained"
  )
  # The setup link may be wider than the box; then the box grows.
  for line in "${lines[@]}"; do
    plain=${line//$GREEN/}
    plain=${plain//$RESET/}
    if ((${#plain} + 4 > width)); then width=$((${#plain} + 4)); fi
  done
  printf '\n  ┌%s┐\n' "$(repeat '─' "$width")"
  for line in "${lines[@]}"; do
    plain=${line//$GREEN/}
    plain=${plain//$RESET/}
    printf '  │  %s%*s│\n' "$line" $((width - ${#plain} - 2)) ''
  done
  printf '  └%s┘\n\n' "$(repeat '─' "$width")"
}

# --- Already installed ------------------------------------------------------------

existing_install() {
  local version url choice
  version=$(env_get PAGELET_VERSION)
  url=$(env_get PUBLIC_URL)
  printf '\n  PageLet is already installed on this server (version %s, %s).\n' "${version:-unknown}" "${url:-no address}"
  if [[ $OPT_YES == 1 ]]; then
    choice=1
  else
    choice=$(ask_choice "What would you like to do?" \
      "Repair: check everything and restart (keeps all your content)" \
      "Change settings: domain, email, firewall, backups" \
      "Update to the newest version" \
      "Quit")
  fi
  case $choice in
    1)
      DOMAIN=$(env_get DOMAIN)
      EMAIL=$(env_get ACME_EMAIL)
      BACKUPS=$([[ $(env_get AUTO_BACKUPS) == false ]] && echo n || echo y)
      FIREWALL=n
      # Keep the address chosen when installing.
      if [[ -z $DOMAIN ]]; then
        SERVER_IP=$(env_get PUBLIC_URL)
        SERVER_IP=${SERVER_IP#http://}
        SERVER_IP=${SERVER_IP%%/*}
      fi
      OPT_VERSION=${OPT_VERSION:-$version}
      install_docker
      set_up
      final_box
      ;;
    2)
      ask_questions "$(env_get DOMAIN)" "$(env_get ACME_EMAIL)" y \
        "$([[ $(env_get AUTO_BACKUPS) == false ]] && echo n || echo y)"
      check_dns
      OPT_VERSION=${OPT_VERSION:-$version}
      install_docker
      set_up
      final_box
      ;;
    3)
      install_docker
      if [[ -x /usr/local/bin/pagelet ]]; then
        local update=(update)
        [[ -n $OPT_VERSION ]] && update+=(--version "$OPT_VERSION")
        exec /usr/local/bin/pagelet "${update[@]}"
      fi
      die "The pagelet command is missing." "Choose Repair first, then update."
      ;;
    *) exit 0 ;;
  esac
}

# --- Main ---------------------------------------------------------------------------

main() {
  printf '\n  %sPageLet installer%s  v%s\n' "$BOLD" "$RESET" "$INSTALLER_VERSION"
  printf '  This will install PageLet on this server. It takes about 5 minutes.\n'

  title "Checking your server"
  check_root
  need_tty
  check_os
  if [[ -f $ENV_FILE ]]; then
    existing_install
    return
  fi
  check_memory
  check_disk
  check_ports
  check_internet

  install_docker
  ask_questions
  check_dns
  set_up
  final_box
}

main
