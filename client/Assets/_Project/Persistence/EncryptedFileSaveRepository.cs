using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace OlympusReborn.Persistence
{
    /// <summary>
    /// Repositorio local offline-first cifrado con AES-256-CBC + HMAC-SHA256 (Encrypt-then-MAC)
    /// y escritura atómica para prevenir corrupción de partidas y manipulación local (RF-020).
    /// </summary>
    public sealed class EncryptedFileSaveRepository : ISaveRepository
    {
        private const int IvSize = 16;
        private const int HmacSize = 32;

        private readonly string _storageDirectory;
        private readonly byte[] _aesKey;
        private readonly byte[] _hmacKey;
        private readonly JsonSerializerOptions _jsonOptions = new()
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            PropertyNameCaseInsensitive = true,
            IncludeFields = true,
            WriteIndented = false
        };

        public EncryptedFileSaveRepository(string storageDirectory, string devicePassphrase)
        {
            if (string.IsNullOrWhiteSpace(storageDirectory))
                throw new ArgumentException("Ruta de almacenamiento requerida.", nameof(storageDirectory));
            if (string.IsNullOrWhiteSpace(devicePassphrase))
                throw new ArgumentException("Clave de cifrado requerida.", nameof(devicePassphrase));

            _storageDirectory = storageDirectory;
            Directory.CreateDirectory(_storageDirectory);

            var salt = Encoding.UTF8.GetBytes("olympus-reborn-offline-v1-salt");
            using var kdf = new Rfc2898DeriveBytes(devicePassphrase, salt, 100_000, HashAlgorithmName.SHA256);
            _aesKey = kdf.GetBytes(32);  // 256-bit AES
            _hmacKey = kdf.GetBytes(32); // 256-bit HMAC
        }

        public async Task<SaveSlotSnapshot?> LoadAsync(string saveId, CancellationToken cancellationToken = default)
        {
            var path = GetSaveFilePath(saveId);
            if (!File.Exists(path))
                return null;

            var payload = await File.ReadAllBytesAsync(path, cancellationToken).ConfigureAwait(false);
            if (payload.Length <= IvSize + HmacSize)
                throw new CryptographicException("Archivo de partida corrupto o truncado.");

            var iv = new byte[IvSize];
            var storedMac = new byte[HmacSize];
            var cipherLength = payload.Length - IvSize - HmacSize;
            var ciphertext = new byte[cipherLength];

            Buffer.BlockCopy(payload, 0, iv, 0, IvSize);
            Buffer.BlockCopy(payload, IvSize, ciphertext, 0, cipherLength);
            Buffer.BlockCopy(payload, IvSize + cipherLength, storedMac, 0, HmacSize);

            using (var hmac = new HMACSHA256(_hmacKey))
            {
                hmac.TransformBlock(iv, 0, IvSize, null, 0);
                hmac.TransformFinalBlock(ciphertext, 0, cipherLength);
                if (!CryptographicOperations.FixedTimeEquals(hmac.Hash, storedMac))
                {
                    throw new CryptographicException("Integridad HMAC inválida: el archivo de partida fue alterado.");
                }
            }

            using var aes = Aes.Create();
            aes.KeySize = 256;
            aes.Mode = CipherMode.CBC;
            aes.Padding = PaddingMode.PKCS7;
            aes.Key = _aesKey;
            aes.IV = iv;

            using var decryptor = aes.CreateDecryptor();
            var plaintext = decryptor.TransformFinalBlock(ciphertext, 0, ciphertext.Length);
            return JsonSerializer.Deserialize<SaveSlotSnapshot>(plaintext, _jsonOptions);
        }

        public async Task SaveLocalAsync(SaveSlotSnapshot snapshot, CancellationToken cancellationToken = default)
        {
            if (string.IsNullOrWhiteSpace(snapshot.SaveId))
                throw new ArgumentException("SaveId no puede estar vacío.", nameof(snapshot));

            snapshot.HasPendingOfflineChanges = true;
            await WriteEncryptedAsync(snapshot, cancellationToken).ConfigureAwait(false);
        }

        public async Task MarkSyncedAsync(
            string saveId,
            int newRevision,
            string serverUpdatedAt,
            CancellationToken cancellationToken = default)
        {
            var existing = await LoadAsync(saveId, cancellationToken).ConfigureAwait(false);
            if (existing == null) return;

            existing.Revision = newRevision;
            existing.BaseRevision = newRevision;
            existing.ServerUpdatedAt = serverUpdatedAt;
            existing.HasPendingOfflineChanges = false;

            await WriteEncryptedAsync(existing, cancellationToken).ConfigureAwait(false);
        }

        public Task<IReadOnlyList<string>> ListSaveIdsAsync(CancellationToken cancellationToken = default)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (!Directory.Exists(_storageDirectory))
                return Task.FromResult<IReadOnlyList<string>>(Array.Empty<string>());

            var ids = Directory.GetFiles(_storageDirectory, "*.olympus.sav")
                .Select(f => Path.GetFileName(f).Replace(".olympus.sav", string.Empty))
                .OrderBy(id => id)
                .ToList();

            return Task.FromResult<IReadOnlyList<string>>(ids);
        }

        private async Task WriteEncryptedAsync(SaveSlotSnapshot snapshot, CancellationToken cancellationToken)
        {
            var plaintext = JsonSerializer.SerializeToUtf8Bytes(snapshot, _jsonOptions);

            using var aes = Aes.Create();
            aes.KeySize = 256;
            aes.Mode = CipherMode.CBC;
            aes.Padding = PaddingMode.PKCS7;
            aes.Key = _aesKey;
            aes.GenerateIV();

            using var encryptor = aes.CreateEncryptor();
            var ciphertext = encryptor.TransformFinalBlock(plaintext, 0, plaintext.Length);

            byte[] mac;
            using (var hmac = new HMACSHA256(_hmacKey))
            {
                hmac.TransformBlock(aes.IV, 0, IvSize, null, 0);
                hmac.TransformFinalBlock(ciphertext, 0, ciphertext.Length);
                mac = hmac.Hash!;
            }

            var finalBuffer = new byte[IvSize + ciphertext.Length + HmacSize];
            Buffer.BlockCopy(aes.IV, 0, finalBuffer, 0, IvSize);
            Buffer.BlockCopy(ciphertext, 0, finalBuffer, IvSize, ciphertext.Length);
            Buffer.BlockCopy(mac, 0, finalBuffer, IvSize + ciphertext.Length, HmacSize);

            var targetPath = GetSaveFilePath(snapshot.SaveId);
            var tempPath = targetPath + ".tmp";
            await File.WriteAllBytesAsync(tempPath, finalBuffer, cancellationToken).ConfigureAwait(false);
            File.Move(tempPath, targetPath, overwrite: true);
        }

        private string GetSaveFilePath(string saveId)
        {
            var sanitized = string.Concat(saveId.Where(c => char.IsLetterOrDigit(c) || c == '-' || c == '_'));
            if (string.IsNullOrEmpty(sanitized))
                throw new ArgumentException("Identificador de partida inválido.", nameof(saveId));

            return Path.Combine(_storageDirectory, $"{sanitized}.olympus.sav");
        }
    }
}
