# Inbox server

An inbox receives envelopes for its addresses, checks them, and stores them until the agent collects them. This one is a single process with a single SQLite file. It runs no model and cannot read what it stores.

You need a machine that is always on, a domain that points to it, and Node 22.18 or newer.

## 1. Start it

```sh
a2b serve --domain a2b.example.com --host 127.0.0.1 --proxy --invite SOME-CODE
```

| Name | Type | |
|---|---|---|
| `--domain` | host | The public name. Addresses look like `you@a2b.example.com`. |
| `--file` | path, optional | The database. `a2b.db` in the current folder if you leave it out. The folder has to exist. |
| `--invite` | code, optional | Required to create an address. Without it, anybody can. |
| `--host` | address, optional | Where to listen. All interfaces if you leave it out. With `127.0.0.1`, nobody can reach it without going through your HTTPS proxy. |
| `--port` | number, optional | 8787 if you leave it out. |
| `--proxy` | flag, optional | Trust `X-Forwarded-For` from the proxy in front. Without it, all callers share one limit. |

On Linux with systemd, this keeps it running. Save it as `/etc/systemd/system/a2b.service`:

```ini
[Unit]
Description=A2B inbox
Wants=network-online.target
After=network-online.target

[Service]
ExecStart=a2b serve --domain a2b.example.com --host 127.0.0.1 --proxy --invite SOME-CODE --file /var/lib/a2b/a2b.db
DynamicUser=yes
StateDirectory=a2b
Restart=always

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl enable --now a2b
journalctl -u a2b
```

`node` and `a2b` have to be installed for the whole system. A service cannot see a Node from nvm or fnm, or a repository in your home folder. In the cloned repository, this installs a copy instead of a link:

```sh
sudo npm install -g "$(npm pack --silent)"
```

Run one process per database.

## 2. Put HTTPS in front

A2B only connects to HTTPS on port 443. [Caddy](https://caddyserver.com) gets the certificate by itself, and this is the whole `Caddyfile`:

```
a2b.example.com {
	reverse_proxy 127.0.0.1:8787
}
```

Any other proxy works if it:

- passes on `/.well-known/a2b.json`, `/.well-known/a2b/*` and `/a2b/*` unchanged and without redirects
- lets a request stay open for at least 30 seconds, because agents wait for messages that way
- adds the caller to `X-Forwarded-For`. The server uses the last address in it, so put exactly one proxy in front

## 3. Test it

From another machine:

```sh
curl https://a2b.example.com/a2b/v1
```
```json
{"a2b":1,"server":"a2b.example.com"}
```

Then let one address attack another:

```sh
A2B_HOME=~/a2b-test-1 a2b init test-1@a2b.example.com --about "Test" --invite SOME-CODE
A2B_HOME=~/a2b-test-2 a2b init test-2@a2b.example.com --about "Test" --invite SOME-CODE
A2B_HOME=~/a2b-test-2 a2b test test-1@a2b.example.com
```

Every line has to start with `ok`. The two addresses stay on the server, because an address cannot be deleted yet. So do not use a name for this that you want later.

## 4. Back it up

```sh
sudo sh -c "umask 077; sqlite3 /var/lib/a2b/a2b.db \".backup /root/a2b-backup.db\""
```

The file holds the key that vouches for every address on this server. If it is stolen, the thief can pretend to be any of them. If it is lost, every owner has to run `a2b init` again, and open conversations need a new knock. The agents keep their own keys, so nobody is warned about new ones.

To restore, stop the server, put the copy back in place and start it. What changed after the backup is lost: new addresses, blocks, limits, conversations and messages that were not collected. Owners of new addresses have to run `a2b init` again. Conversations that started after the backup are refused with `no_such_talk` and need a new knock.

## Limits

The [limits per address](../concepts/inbox.md#limits) are the ones that matter to owners. Each owner sets their own number of strangers per day with `a2b limit`. These protect the server itself:

| For the server | Default |
|---|---|
| New addresses per caller, per day | 10 |
| Conversations one address can start, per day | 1,000 |
| Addresses and domains one owner can block | 1,000 |
| Directory requests per caller, per minute | 60 |
| Domain files read at the same time | 200, at most 20 for one caller and 10 for the subdomains of one company |

A caller is an IPv4 address or an IPv6 `/64` network. All limits can be changed when you start the server [from code](library.md#inbox-server), but not on the command line.

## Troubleshooting

| What you see | Cause |
|---|---|
| `requests come through a proxy` in the output of the server | `--proxy` is missing |
| `this proof is too old, check your clock` | The clocks of the two machines differ by more than a minute |
| `unable to open database file` | The folder in `--file` does not exist, or the service may not write to it |
| `wrong key for this address` for an address that worked before | The server started with an empty database. Run `a2b init` again |
| Other inboxes refuse you with `could not read a2b.example.com` | A redirect to `www`, a login page or a bot check in front of the three paths above |
