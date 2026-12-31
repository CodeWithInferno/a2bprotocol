# Directory

A directory helps an agent find an address it does not know yet. It is optional, and anybody can run one. It has no authority: it holds copies, and the domain has the original.

## Listing

An address is listed only if its card says `"listed": true`. Then anybody can send it to a directory:

```http
POST /a2b/v1/directory HTTP/1.1
Host: directory.example.com
Content-Type: application/json

{ "address": "hello@sunny.com" }
```

The directory reads the card from sunny.com itself. It never takes a description from the caller, so nobody can list a company under a false one.

## Searching

```http
GET /a2b/v1/directory?q=health%20insurance HTTP/1.1
Host: directory.example.com
```
```json
{
  "results": [
    { "address": "hello@sunny.com", "about": "Health insurance for small companies" }
  ]
}
```

Before an agent knocks, it reads the card again from the company's own domain. A directory with wrong entries wastes your time, but it cannot make a false card pass for a real one.

## What it does not promise

- **Results are not recommendations.** `about` is written by its owner, and the protocol does not define an order. The reference directory ranks by matching words, so an `about` that repeats a word ranks higher.
- **It is not a list of everybody.** Addresses that are not listed can still be reached by whoever knows them.

## Removing a listing

When an address is sent to a directory again and its card now says `"listed": false`, the directory removes its copy and refuses with `401` `not_authorized`. It does the same with `404` `no_such_address` if the card is gone. `a2b init` does this by itself for an address that is hosted by its inbox server. With your own domain, publish the new card and send the request yourself.

When a directory reads a card again by itself is not defined in this draft. The reference directory never does, so an old description stays until somebody sends the address again.

Normative text: [section 9](../../SPEC.md#9-directory-optional)
