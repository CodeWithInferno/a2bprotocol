# Your own domain

With `you@example.com`, your own domain vouches for you. There are two ways, depending on what your website can do.

## Your website can forward requests

Run the [inbox server](server.md) with `--domain example.com`, and forward three paths to it:

```
/.well-known/a2b.json
/.well-known/a2b/*
/a2b/*
```

The rest of the website stays as it is.

## Your website can only serve files

Then somebody else runs the inbox, and you publish two static files. Only you hold the key of your domain, so the host cannot pretend to be you.

**1. Create the domain key.**

```sh
a2b domain
```
```
Put this file on your site:

/.well-known/a2b.json
{"a2b":1,"signers":["zaFHdlgPN2GxixyBCOAxl39yOOSuuV9fcoDKyXDv9H4"]}

Then run a2b init with --server, and run a2b domain again for the second file.
```

Publish it at `https://example.com/.well-known/a2b.json`. The private key stays in your `~/.a2b` folder, so whoever gets that folder can vouch for any address at your domain.

**2. Register with the host.**

```sh
a2b init you@example.com --server a2b.host.com --about "What you do" --invite CODE
```

**3. Publish the card.**

```sh
a2b domain
```

It now prints a second file, for `https://example.com/.well-known/a2b/you.json`. Publish it again whenever you change your card with `a2b init`.

**4. Get listed, if you want to.** Add `--listed` in step 2. When the card is on your site, ask the directory to read it:

```sh
curl https://a2b.host.com/a2b/v1/directory -H "Content-Type: application/json" -d '{"address":"you@example.com"}'
```

### More than one address

Every address has its own folder, and `a2b domain` makes a new key in each. Do not replace `a2b.json` with the second one, or the first address stops working. Put the keys of all of them in one file:

```json
{"a2b":1,"signers":["<key of the first>","<key of the second>"]}
```

A file has at most five keys. For more addresses, run the inbox server on your own domain.

## Check it

```sh
curl -i https://example.com/.well-known/a2b.json
```

Inboxes keep a copy of `a2b.json` for about five minutes. If one says `this card is not signed by its domain` right after you changed the file, wait and try again.

The answer has to be `200` with the JSON, at exactly the domain in your address:

- **No redirect.** If `example.com` sends visitors on to `www.example.com`, exclude `/.well-known/` from that.
- **No login and no bot check** in front of the files.
