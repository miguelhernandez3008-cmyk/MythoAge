using System;
using System.Collections.Generic;
using OlympusReborn.Combat.Models;
using OlympusReborn.Combat.Progression;
using OlympusReborn.Combat.StateMachines;
using OlympusReborn.Core.Domain;
using UnityEngine;

namespace OlympusReborn.Combat.Controllers
{
    /// <summary>
    /// Frame de entrada agnóstico del dispositivo (alimentado por Unity Input System:
    /// joystick virtual táctil en Android/iOS o WASD + Mouse/Gamepad en PC).
    /// </summary>
    public struct CombatInputFrame
    {
        public Vector2 MoveAxis;
        public bool LightAttackPressed;
        public bool DodgePressed;
        public bool ToggleLockOnPressed;
        public AbilitySlot? RequestedAbilitySlot;
    }

    /// <summary>
    /// Controlador principal 3D en tercera persona para Unity 6 URP (ADR-001).
    /// Coordina movimiento relativo a cámara, lock-on, esquiva con i-frames, combos y 4 habilidades.
    /// </summary>
    [RequireComponent(typeof(CharacterController))]
    public sealed class ThirdPersonCombatController : MonoBehaviour
    {
        [Header("Referencias")]
        [SerializeField] private Transform? cameraTransform;

        [Header("Movimiento 3D")]
        [SerializeField] private float moveSpeed = 6.2f;
        [SerializeField] private float dodgeSpeed = 11.5f;
        [SerializeField] private float rotationSmoothSpeed = 14f;
        [SerializeField] private float gravity = -24f;

        private CharacterController _characterController = null!;
        private readonly ComboStateMachine _combo = new();
        private readonly DodgeRollState _dodge = new();
        private readonly LockOnTargetingSystem _lockOn = new();

        private HeroAbilityLoadout? _abilityLoadout;
        private HeroStats _currentStats;
        private Vector3 _dodgeDirection;
        private float _verticalVelocity;

        public int MaxHp { get; private set; }
        public int CurrentHp { get; private set; }
        public bool IsInIFrames => _dodge.IsInIFrames;
        public LockOnTargetingSystem LockOn => _lockOn;

        public event Action<int, float>? OnComboStepTriggered;
        public event Action<AbilityDefinition>? OnAbilityCast;
        public event Action<DamageResult>? OnDamageReceived;

        private void Awake()
        {
            _characterController = GetComponent<CharacterController>();
        }

        public void InitializeHero(HeroStats stats, int level, IEnumerable<AbilityDefinition> abilities)
        {
            _currentStats = stats;
            MaxHp = ProgressionCalculator.ComputeMaxHp(stats, level);
            CurrentHp = MaxHp;
            var maxDivine = ProgressionCalculator.ComputeMaxDivineEnergy(stats);
            _abilityLoadout = new HeroAbilityLoadout(abilities, maxDivine);
        }

        public void SimulateFrame(CombatInputFrame input, IReadOnlyList<ILockOnTarget> nearbyTargets, float deltaTime)
        {
            _dodge.Tick(deltaTime);
            _abilityLoadout?.Tick(deltaTime);

            if (_combo.Tick(deltaTime, out var autoStep, out var autoMult))
            {
                OnComboStepTriggered?.Invoke(autoStep, autoMult);
            }

            if (input.ToggleLockOnPressed)
            {
                if (_lockOn.IsLockedOn)
                {
                    _lockOn.ClearLock();
                }
                else
                {
                    var camFwd = cameraTransform != null ? cameraTransform.forward : transform.forward;
                    _lockOn.AcquireNearestTarget(transform.position, camFwd, nearbyTargets);
                }
            }

            _lockOn.ValidateTargetDistance(transform.position);

            var moveWorldDir = ComputeCameraRelativeDirection(input.MoveAxis);

            if (input.DodgePressed && _dodge.TryStartDodge())
            {
                _combo.Reset();
                _dodgeDirection = moveWorldDir.sqrMagnitude > 0.01f ? moveWorldDir : transform.forward;
            }

            if (!_dodge.IsDodging)
            {
                if (input.RequestedAbilitySlot.HasValue &&
                    _abilityLoadout != null &&
                    _abilityLoadout.TryCast(input.RequestedAbilitySlot.Value, out var castAbility) &&
                    castAbility != null)
                {
                    _combo.Reset();
                    OnAbilityCast?.Invoke(castAbility);
                }
                else if (input.LightAttackPressed && _combo.TryRequestAttack(out var step, out var mult))
                {
                    _abilityLoadout?.RestoreDivineEnergy(3f);
                    OnComboStepTriggered?.Invoke(step, mult);
                }
            }

            ApplyMovementAndRotation(moveWorldDir, deltaTime);
        }

        public DamageResult ReceiveAttack(HeroStats attackerStats, DamageType damageType, float powerMultiplier, bool isCrit = false)
        {
            var result = ProgressionCalculator.CalculateDamage(new DamageRequest
            {
                AttackerStats = attackerStats,
                DefenderStats = _currentStats,
                DamageType = damageType,
                ScalingStat = StatType.ATK,
                PowerMultiplier = powerMultiplier,
                IsCritical = isCrit,
                IsDefenderInDodgeIFrames = _dodge.IsInIFrames,
                PatronGodReputation = 50
            });

            if (!result.WasDodged && result.FinalDamage > 0)
            {
                CurrentHp = Math.Max(0, CurrentHp - result.FinalDamage);
            }

            OnDamageReceived?.Invoke(result);
            return result;
        }

        private Vector3 ComputeCameraRelativeDirection(Vector2 moveAxis)
        {
            if (moveAxis.sqrMagnitude < 0.001f)
                return Vector3.zero;

            var clamped = Vector2.ClampMagnitude(moveAxis, 1f);
            if (cameraTransform == null)
                return new Vector3(clamped.x, 0f, clamped.y);

            var camFwd = cameraTransform.forward;
            var camRight = cameraTransform.right;
            camFwd.y = 0f;
            camRight.y = 0f;
            camFwd.Normalize();
            camRight.Normalize();

            return (camFwd * clamped.y + camRight * clamped.x).normalized;
        }

        private void ApplyMovementAndRotation(Vector3 desiredMoveDir, float deltaTime)
        {
            if (_characterController.isGrounded && _verticalVelocity < 0f)
            {
                _verticalVelocity = -2f;
            }
            _verticalVelocity += gravity * deltaTime;

            var horizontalVelocity = _dodge.IsDodging
                ? _dodgeDirection * dodgeSpeed
                : desiredMoveDir * (_combo.IsAttacking ? moveSpeed * 0.45f : moveSpeed);

            var finalMotion = (horizontalVelocity + Vector3.up * _verticalVelocity) * deltaTime;
            _characterController.Move(finalMotion);

            Vector3 lookDirection;
            if (_lockOn.IsLockedOn && !_dodge.IsDodging && _lockOn.CurrentTarget?.TargetTransform != null)
            {
                lookDirection = _lockOn.CurrentTarget.TargetTransform.position - transform.position;
                lookDirection.y = 0f;
            }
            else
            {
                lookDirection = _dodge.IsDodging ? _dodgeDirection : desiredMoveDir;
            }

            if (lookDirection.sqrMagnitude > 0.001f)
            {
                var targetRot = Quaternion.LookRotation(lookDirection.normalized, Vector3.up);
                transform.rotation = Quaternion.Slerp(transform.rotation, targetRot, rotationSmoothSpeed * deltaTime);
            }
        }
    }
}
