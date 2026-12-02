use chrono::Utc;
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;

fn default_token_ver() -> i64 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TokenClaims {
    pub sub: String,
    pub username: String,
    pub full_name: String,
    pub role: String,
    #[serde(default)]
    pub sid: Option<String>,
    #[serde(default = "default_token_ver")]
    pub ver: i64,
    #[serde(default)]
    pub pwd_reset: bool,
    pub iat: i64,
    pub exp: i64,
}

pub fn generate_temp_password(length: usize) -> String {
    const UPPER: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ";
    const LOWER: &[u8] = b"abcdefghjkmnpqrstuvwxyz";
    const DIGITS: &[u8] = b"23456789";
    const SYMBOLS: &[u8] = b"!@#$%^&*-_+=";
    const ALL: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%^&*-_+=";

    let target_len = length.max(14);
    let mut chars: Vec<u8> = Vec::with_capacity(target_len);
    let mut rnd = [0u8; 64];
    OsRng.fill_bytes(&mut rnd);

    chars.push(UPPER[(rnd[0] as usize) % UPPER.len()]);
    chars.push(LOWER[(rnd[1] as usize) % LOWER.len()]);
    chars.push(DIGITS[(rnd[2] as usize) % DIGITS.len()]);
    chars.push(SYMBOLS[(rnd[3] as usize) % SYMBOLS.len()]);

    for i in 4..target_len {
        let b = rnd[i % rnd.len()];
        if i % rnd.len() == 0 {
            OsRng.fill_bytes(&mut rnd);
        }
        chars.push(ALL[(b as usize) % ALL.len()]);
    }

    // Fisher-Yates shuffle with OsRng
    for i in (1..chars.len()).rev() {
        let mut idx_bytes = [0u8; 4];
        OsRng.fill_bytes(&mut idx_bytes);
        let j = (u32::from_le_bytes(idx_bytes) as usize) % (i + 1);
        chars.swap(i, j);
    }

    String::from_utf8(chars).unwrap_or_else(|_| "TmpPass!2026#Aa".to_string())
}

#[derive(Clone)]
pub struct TokenSigner {
    secret: Vec<u8>,
}

impl TokenSigner {
    pub fn load_or_create(secret_path: Option<&Path>) -> Self {
        if let Some(path) = secret_path {
            if let Ok(bytes) = std::fs::read(path) {
                if bytes.len() >= 32 {
                    return Self { secret: bytes };
                }
            }
            let mut key = vec![0u8; 32];
            OsRng.fill_bytes(&mut key);
            if let Some(parent) = path.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            let _ = std::fs::write(path, &key);
            return Self { secret: key };
        }

        let mut key = vec![0u8; 32];
        OsRng.fill_bytes(&mut key);
        Self { secret: key }
    }

    pub fn from_secret(secret: Vec<u8>) -> Self {
        Self { secret }
    }

    pub fn sign_user(
        &self,
        user_id: &str,
        username: &str,
        full_name: &str,
        role: &str,
    ) -> Result<String, String> {
        self.sign_user_session(user_id, username, full_name, role, None, 1, false, None)
    }

    pub fn sign_user_session(
        &self,
        user_id: &str,
        username: &str,
        full_name: &str,
        role: &str,
        session_id: Option<&str>,
        token_version: i64,
        pwd_reset: bool,
        ttl_secs_override: Option<i64>,
    ) -> Result<String, String> {
        let now = Utc::now().timestamp();
        let default_ttl = if role == "SUPER_ADMIN" {
            60 * 60 * 8 // 8 hours strict session limit for SUPER_ADMIN
        } else {
            60 * 60 * 24 * 7 // 7 days for multi-day event staff sessions
        };
        let ttl = ttl_secs_override.unwrap_or(default_ttl).max(60);
        let claims = TokenClaims {
            sub: user_id.to_string(),
            username: username.to_string(),
            full_name: full_name.to_string(),
            role: role.to_string(),
            sid: session_id.map(|s| s.to_string()),
            ver: token_version,
            pwd_reset,
            iat: now,
            exp: now + ttl,
        };
        let payload_json = serde_json::to_vec(&claims).map_err(|e| e.to_string())?;
        let payload_b64 = b64url_encode(&payload_json);
        let sig = hmac_sha256(&self.secret, payload_b64.as_bytes());
        let sig_b64 = b64url_encode(&sig);
        Ok(format!("{}.{}", payload_b64, sig_b64))
    }

    pub fn verify(&self, token: &str) -> Result<TokenClaims, String> {
        let parts: Vec<&str> = token.trim().split('.').collect();
        if parts.len() != 2 {
            return Err("Malformed session token".to_string());
        }
        let payload_b64 = parts[0];
        let sig_b64 = parts[1];

        let expected_sig = hmac_sha256(&self.secret, payload_b64.as_bytes());
        let provided_sig =
            b64url_decode(sig_b64).ok_or_else(|| "Invalid token signature encoding".to_string())?;

        if !constant_time_eq(&expected_sig, &provided_sig) {
            return Err("Invalid session token signature".to_string());
        }

        let payload_bytes = b64url_decode(payload_b64)
            .ok_or_else(|| "Invalid token payload encoding".to_string())?;
        let claims: TokenClaims =
            serde_json::from_slice(&payload_bytes).map_err(|e| e.to_string())?;

        if Utc::now().timestamp() > claims.exp {
            return Err("Session token has expired. Please sign in again.".to_string());
        }

        Ok(claims)
    }
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut k_pad = [0u8; 64];
    if key.len() > 64 {
        let mut h = Sha256::new();
        h.update(key);
        let hashed = h.finalize();
        k_pad[..32].copy_from_slice(&hashed);
    } else {
        k_pad[..key.len()].copy_from_slice(key);
    }

    let mut o_key_pad = [0x5cu8; 64];
    let mut i_key_pad = [0x36u8; 64];
    for i in 0..64 {
        o_key_pad[i] ^= k_pad[i];
        i_key_pad[i] ^= k_pad[i];
    }

    let mut inner = Sha256::new();
    inner.update(i_key_pad);
    inner.update(data);
    let inner_hash = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(o_key_pad);
    outer.update(inner_hash);
    let res = outer.finalize();
    let mut out = [0u8; 32];
    out.copy_from_slice(&res);
    out
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

const B64_ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

fn b64url_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity((input.len() * 4).div_ceil(3));
    let mut i = 0;
    while i < input.len() {
        let b0 = input[i] as u32;
        let b1 = if i + 1 < input.len() {
            input[i + 1] as u32
        } else {
            0
        };
        let b2 = if i + 2 < input.len() {
            input[i + 2] as u32
        } else {
            0
        };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(B64_ALPHABET[((n >> 18) & 0x3F) as usize] as char);
        out.push(B64_ALPHABET[((n >> 12) & 0x3F) as usize] as char);
        if i + 1 < input.len() {
            out.push(B64_ALPHABET[((n >> 6) & 0x3F) as usize] as char);
        }
        if i + 2 < input.len() {
            out.push(B64_ALPHABET[(n & 0x3F) as usize] as char);
        }
        i += 3;
    }
    out
}

fn b64url_val(c: u8) -> Option<u32> {
    match c {
        b'A'..=b'Z' => Some((c - b'A') as u32),
        b'a'..=b'z' => Some((c - b'a' + 26) as u32),
        b'0'..=b'9' => Some((c - b'0' + 52) as u32),
        b'-' => Some(62),
        b'_' => Some(63),
        _ => None,
    }
}

fn b64url_decode(input: &str) -> Option<Vec<u8>> {
    let bytes = input.as_bytes();
    if bytes.is_empty() {
        return Some(Vec::new());
    }
    let mut out = Vec::with_capacity((bytes.len() * 3) / 4);
    let mut i = 0;
    while i < bytes.len() {
        let rem = bytes.len() - i;
        if rem == 1 {
            return None;
        }
        let v0 = b64url_val(bytes[i])?;
        let v1 = b64url_val(bytes[i + 1])?;
        let v2 = if rem > 2 {
            b64url_val(bytes[i + 2])?
        } else {
            0
        };
        let v3 = if rem > 3 {
            b64url_val(bytes[i + 3])?
        } else {
            0
        };
        let n = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
        out.push(((n >> 16) & 0xFF) as u8);
        if rem > 2 {
            out.push(((n >> 8) & 0xFF) as u8);
        }
        if rem > 3 {
            out.push((n & 0xFF) as u8);
        }
        i += 4;
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sign_and_verify_token() {
        let signer = TokenSigner::from_secret(b"0123456789abcdef0123456789abcdef".to_vec());
        let token = signer
            .sign_user("u-1", "operator", "CRM Operations Director", "crm_operator")
            .unwrap();
        let claims = signer.verify(&token).unwrap();
        assert_eq!(claims.sub, "u-1");
        assert_eq!(claims.username, "operator");
        assert_eq!(claims.role, "crm_operator");

        // Tamper test
        let tampered = format!("{}x", token);
        assert!(signer.verify(&tampered).is_err());
    }
}
