"""Opens the A2B examples with Python instead of TypeScript. Run: uv run --with 'cryptography>=47' vectors/check.py"""
import base64, json, pathlib, sys
from cryptography.exceptions import InvalidSignature, InvalidTag
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from cryptography.hazmat.primitives.hpke import AEAD, KDF, KEM, Suite

v = json.loads(pathlib.Path(__file__).with_name("v1.json").read_text())
raw = lambda s: base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
suite = Suite(KEM.X25519, KDF.HKDF_SHA256, AEAD.AES_256_GCM)
lock = X25519PrivateKey.from_private_bytes(raw(v["receiver"]["private"]["lock"]))

def signed(key, signature, text):
    try:
        Ed25519PublicKey.from_public_bytes(raw(key)).verify(raw(signature), text.encode())
        return True
    except InvalidSignature:
        return False

def read(envelope, sign_key):
    card = envelope["card"]
    if not any(signed(k, card["signature"], "a2b-card-v1." + card["card"]) for k in v["domain"]["file"]["signers"]):
        return "card"
    if not signed(sign_key, envelope["signature"], f"a2b-message-v1.{envelope['outside']}.{envelope['sealed']}"):
        return "signature"
    try:
        return json.loads(suite.decrypt(raw(envelope["sealed"]), lock, info=f"a2b-message-v1.{envelope['outside']}".encode()))
    except InvalidTag:
        return "lock"

results = [("valid", read(v["valid"]["envelope"], v["sender"]["keys"]["sign"]) == v["valid"]["inside"])]
results += [(b["why"], read(b["envelope"], b["signature_key"]) == b["fails_at"]) for b in v["invalid"]]
for name, ok in results:
    print("ok  " if ok else "FAIL", name)
sys.exit(not all(ok for _, ok in results))
