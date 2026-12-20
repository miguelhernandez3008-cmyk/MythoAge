using System.Collections.Generic;
using UnityEngine;

namespace OlympusReborn.Combat.Controllers
{
    public interface ILockOnTarget
    {
        string TargetId { get; }
        Transform TargetTransform { get; }
        bool IsAlive { get; }
    }

    /// <summary>
    /// Sistema de fijación orbital (Lock-On) para combate 3D en tercera persona (ADR-001).
    /// Prioriza enemigos vivos dentro de radio y cono frontal de cámara.
    /// </summary>
    public sealed class LockOnTargetingSystem
    {
        public float MaxLockRadius { get; set; } = 18f;
        public ILockOnTarget? CurrentTarget { get; private set; }
        public bool IsLockedOn => CurrentTarget != null && CurrentTarget.IsAlive;

        public ILockOnTarget? AcquireNearestTarget(
            Vector3 playerPosition,
            Vector3 cameraForward,
            IReadOnlyList<ILockOnTarget> candidates)
        {
            ILockOnTarget? best = null;
            var bestScore = float.MaxValue;
            var flatForward = new Vector3(cameraForward.x, 0f, cameraForward.z).normalized;

            for (var i = 0; i < candidates.Count; i++)
            {
                var candidate = candidates[i];
                if (!candidate.IsAlive || candidate.TargetTransform == null)
                    continue;

                var delta = candidate.TargetTransform.position - playerPosition;
                var distance = delta.magnitude;
                if (distance > MaxLockRadius || distance < 0.01f)
                    continue;

                var flatDir = new Vector3(delta.x, 0f, delta.z).normalized;
                var alignmentPenalty = (1f - Vector3.Dot(flatForward, flatDir)) * 6f;
                var score = distance + alignmentPenalty;

                if (score < bestScore)
                {
                    bestScore = score;
                    best = candidate;
                }
            }

            CurrentTarget = best;
            return CurrentTarget;
        }

        public void ValidateTargetDistance(Vector3 playerPosition)
        {
            if (CurrentTarget == null) return;

            if (!CurrentTarget.IsAlive || CurrentTarget.TargetTransform == null)
            {
                ClearLock();
                return;
            }

            var dist = Vector3.Distance(playerPosition, CurrentTarget.TargetTransform.position);
            if (dist > MaxLockRadius * 1.2f)
            {
                ClearLock();
            }
        }

        public void ClearLock()
        {
            CurrentTarget = null;
        }
    }
}
