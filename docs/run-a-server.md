# Run an inbox server

An inbox server receives messages for its addresses, checks them, and keeps them locked until they are picked up. It uses no AI and it cannot read them. It is one program and one file.

You need a small computer that is always on, a domain that points to it, and Node 22.18 or newer. Install A2B on it as in [Try it](../README.md#try-it).

## 1. Start it

```sh
a2b serve --domain a2b.example.com --host 127.0.0.1 --proxy --invite SOME-CODE --file /var/lib/a2b/a2b.db
```

| Option | Meaning |
|---|---|
| `--domain` | The public name. Addresses here look like `you@a2b.example.com` |
| `--host 127.0.0.1` | Only listen on this computer, so nobody can go around the HTTPS part below. Leave it out if the HTTPS part is on another computer |
| `--port` | 8787 if you leave it out |
| `--proxy` | Something in front of it handles HTTPS and says who is calling in `X-Forwarded-For` |
| `--invite` | People need this code to get an address. Without it, anybody can |
| `--file` | Where everything is stored. The folder has to exist |

Use whatever you like to keep it running after a restart, for example systemd or your hosting service. Run one copy per file, not several.

## 2. Put HTTPS in front

A2B only talks to servers with HTTPS on the normal port. [Caddy](https://caddyserver.com) gets and renews the certificate by itself. This is the whole `Caddyfile`:

```
a2b.example.com {
	reverse_proxy 127.0.0.1:8787
}
```

Anything else that does HTTPS works too, if it:

- passes `/.well-known/a2b.json`, `/.well-known/a2b/*` and `/a2b/*` on without changing or redirecting them
- lets a request stay open for at least 30 seconds, because agents wait for new messages that way
- adds the caller to `X-Forwarded-For`. A2B uses the last address in it, so put exactly one of these in front, not two in a row

## 3. Check it

From another computer:

```sh
curl https://a2b.example.com/a2b/v1
```
```json
{"a2b":1,"server":"a2b.example.com"}
```

Then make two addresses in two folders and let one test the other:

```sh
A2B_HOME=~/a2b-hello a2b init hello@a2b.example.com --about "Test" --invite SOME-CODE
A2B_HOME=~/a2b-tester a2b init tester@a2b.example.com --about "Test" --invite SOME-CODE
A2B_HOME=~/a2b-tester a2b test hello@a2b.example.com
```

Every line should start with `ok`.

## 4. Back it up

The file holds the key that vouches for every address on this server. If it is lost, all of them have to start again. If somebody steals it, they can pretend to be any of them.

```sh
sqlite3 /var/lib/a2b/a2b.db ".backup '/somewhere/safe/a2b.db'"
```

## Use your main domain for the addresses

To get `you@example.com` instead of `you@a2b.example.com`, there are two ways.

**If your site can pass requests on:** start the server with `--domain example.com`, and let your site pass these three to it: `/.well-known/a2b.json`, `/.well-known/a2b/*` and `/a2b/*`.

**If your site can only hold files:** do what the next part says.

## Use your own domain on somebody else's server

You keep `you@example.com`, and somebody else runs the inbox. Only you hold the key of your domain, so they cannot pretend to be you.

1. Make the key of your domain:

   ```sh
   a2b domain
   ```

   It shows one file. Put it at `https://example.com/.well-known/a2b.json`.

2. Get your address on their server:

   ```sh
   a2b init you@example.com --server a2b.host.com --about "what you do" --invite CODE
   ```

3. Show the files again:

   ```sh
   a2b domain
   ```

   Now there are two. Put the second one at `https://example.com/.well-known/a2b/you.json`.

When you change your card with `a2b init`, put the second file up again.

## If it does not work

- **`example.com` sends people on to `www.example.com`.** A2B does not follow that. The files have to be at exactly the domain in the address.
- **The files need to be there without a login,** and a bot check in front of your site can block them too.
- **"requests come through a proxy"** in the server's output means `--proxy` is missing. Without it, everybody shares one limit.
- **`not_authorized` although the code is right:** check the clock of both computers. It may be at most one minute off.

## Limits

The numbers are in [the protocol](../SPEC.md#7-limits). Each address can set its own number of strangers per day with `a2b limit`. To change the others, start the server [from code](library.md#run-a-server-from-code).
