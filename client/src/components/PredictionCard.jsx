import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Clock3, LockKeyhole, RefreshCw, Target } from 'lucide-react'
import { fetchUserPredictions, submitPrediction } from '../services/matchApi.js'
import { useAuthStore } from '../stores/authStore.js'
import { useMatchStore } from '../stores/matchStore.js'
import { getApiErrorMessage } from '../utils/format.js'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'

const BUCKETS = ['0-5', '6-10', '11+']
const SETTLED_STATUSES = new Set(['settled', 'scored'])

function predictionKey(prediction) {
  return `${prediction.cycle}:${prediction.innings}:${prediction.over}`
}

function mergePrediction(predictions, incoming) {
  const key = predictionKey(incoming)
  const existing = predictions.find((prediction) => predictionKey(prediction) === key)
  if (
    existing &&
    (existing.status === 'settled' || existing.status === 'void') &&
    incoming.status === 'pending'
  ) {
    return predictions
  }
  return [
    ...predictions.filter((prediction) => predictionKey(prediction) !== key),
    incoming,
  ]
}

function newestFirst(left, right) {
  return right.cycle - left.cycle ||
    right.innings - left.innings ||
    right.over - left.over
}

function outcomeText(prediction) {
  if (prediction.status === 'void') {
    return `Over ${prediction.over}: No result.`
  }
  return `Over ${prediction.over}: ${prediction.actualRuns} runs (${prediction.actualBucket}) · ${prediction.points} pts`
}

export function PredictionCard({ className }) {
  const matchId = useMatchStore((state) => state.activeMatchId)
  const matchStatus = useMatchStore((state) => state.currentMatch?.status)
  const predictionWindow = useMatchStore((state) => state.predictionWindow)
  const refreshRevision = useMatchStore((state) => state.predictionRefreshRevision)
  const user = useAuthStore((state) => state.user)
  const userId = user?.id
  const userRole = user?.role
  const [predictions, setPredictions] = useState([])
  const [predictionOwnerId, setPredictionOwnerId] = useState(null)
  const [predictionMatchId, setPredictionMatchId] = useState(null)
  const [loadStatus, setLoadStatus] = useState('loading')
  const [loadError, setLoadError] = useState('')
  const [selectedBucket, setSelectedBucket] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const submitInProgress = useRef(false)
  const submissionGeneration = useRef(0)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const requestRevision = refreshRevision

    if (userRole !== 'fan') {
      setLoadStatus('ready')
      setLoadError('')
      setPredictions([])
      setPredictionOwnerId(userId ?? null)
      setPredictionMatchId(matchId)
      return () => {
        active = false
        controller.abort()
      }
    }

    setLoadStatus('loading')
    setLoadError('')
    void fetchUserPredictions(matchId, { signal: controller.signal })
      .then((result) => {
        if (
          !active ||
          useMatchStore.getState().predictionRefreshRevision !== requestRevision ||
          useMatchStore.getState().activeMatchId !== matchId ||
          useAuthStore.getState().user?.id !== userId
        ) {
          return
        }
        setPredictions(result)
        setPredictionOwnerId(userId)
        setPredictionMatchId(matchId)
        setLoadStatus('ready')
      })
      .catch((error) => {
        if (
          !active ||
          error?.code === 'ERR_CANCELED' ||
          useMatchStore.getState().predictionRefreshRevision !== requestRevision ||
          useMatchStore.getState().activeMatchId !== matchId ||
          useAuthStore.getState().user?.id !== userId
        ) {
          return
        }
        setLoadError(getApiErrorMessage(error, 'Could not load your predictions.'))
        setLoadStatus('error')
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [matchId, userId, userRole, refreshRevision])

  useEffect(() => {
    submissionGeneration.current += 1
    submitInProgress.current = false
    setIsSubmitting(false)
    setSubmitError('')
  }, [matchId, userId, userRole])

  useEffect(() => {
    setSelectedBucket('')
    setSubmitError('')
  }, [
    matchId,
    predictionWindow?.cycle,
    predictionWindow?.innings,
    predictionWindow?.over,
    predictionWindow?.open,
  ])

  const isCurrentOwner = predictionOwnerId === userId && predictionMatchId === matchId
  const visiblePredictions = isCurrentOwner ? predictions : []
  const windowKey = predictionWindow
    ? `${predictionWindow.cycle}:${predictionWindow.innings}:${predictionWindow.over}`
    : null
  const currentPrediction = windowKey
    ? visiblePredictions.find((prediction) => predictionKey(prediction) === windowKey)
    : null
  const latestInWindow = predictionWindow
    ? visiblePredictions
      .filter((prediction) =>
        prediction.cycle === predictionWindow.cycle &&
        (
          prediction.innings < predictionWindow.innings ||
          (
            prediction.innings === predictionWindow.innings &&
            prediction.over <= predictionWindow.over
          )
        ))
      .sort(newestFirst)[0]
    : null
  const displayedPrediction = currentPrediction ??
    (
      !predictionWindow?.open && matchStatus === 'completed'
        ? latestInWindow
        : null
    )
  const previousSettledPrediction = predictionWindow?.open
    ? visiblePredictions
      .filter((prediction) =>
        prediction.cycle === predictionWindow.cycle &&
        (
          prediction.innings < predictionWindow.innings ||
          (
            prediction.innings === predictionWindow.innings &&
            prediction.over < predictionWindow.over
          )
        ) &&
        (SETTLED_STATUSES.has(prediction.status) || prediction.status === 'void'))
      .sort(newestFirst)[0]
    : null
  const isFan = userRole === 'fan'
  const canSubmit = Boolean(
    isFan &&
    predictionWindow?.open &&
    loadStatus === 'ready' &&
    !currentPrediction &&
    !isSubmitting,
  )

  async function handleSubmit(event) {
    event.preventDefault()
    if (
      !canSubmit ||
      submitInProgress.current ||
      !BUCKETS.includes(selectedBucket) ||
      !predictionWindow
    ) {
      return
    }

    submitInProgress.current = true
    const generation = ++submissionGeneration.current
    const submittedUserId = userId
    const submittedMatchId = matchId
    setIsSubmitting(true)
    setSubmitError('')

    try {
      const prediction = await submitPrediction(
        submittedMatchId,
        {
          cycle: predictionWindow.cycle,
          innings: predictionWindow.innings,
          over: predictionWindow.over,
          bucket: selectedBucket,
        },
      )
      if (
        generation !== submissionGeneration.current ||
        useAuthStore.getState().user?.id !== submittedUserId ||
        useMatchStore.getState().activeMatchId !== submittedMatchId
      ) {
        return
      }
      setPredictions((current) => mergePrediction(current, prediction))
      setPredictionOwnerId(submittedUserId)
      setPredictionMatchId(submittedMatchId)
    } catch (error) {
      if (
        generation !== submissionGeneration.current ||
        useAuthStore.getState().user?.id !== submittedUserId ||
        useMatchStore.getState().activeMatchId !== submittedMatchId
      ) {
        return
      }
      setSubmitError(getApiErrorMessage(error, 'Your prediction could not be submitted.'))
      if (error?.response?.status === 409) {
        const store = useMatchStore.getState()
        store.refreshPredictionData(submittedMatchId)
        if (error.response.data?.error?.code !== 'PREDICTION_ALREADY_SUBMITTED') {
          store.retrySync()
        }
      }
    } finally {
      if (generation === submissionGeneration.current) {
        submitInProgress.current = false
        setIsSubmitting(false)
      }
    }
  }

  const actionLabel = !isFan
    ? 'Fan account required'
    : !predictionWindow
      ? 'Waiting'
      : displayedPrediction?.status === 'pending'
        ? 'Submitted'
        : displayedPrediction && SETTLED_STATUSES.has(displayedPrediction.status)
          ? 'Settled'
          : displayedPrediction?.status === 'void'
            ? 'Voided'
            : predictionWindow.open
              ? 'Open'
              : 'Locked'
  const actionTone = actionLabel === 'Open' || actionLabel === 'Settled'
    ? 'primary'
    : actionLabel === 'Locked' || actionLabel === 'Voided'
      ? 'warning'
      : 'neutral'

  return (
    <SectionCard
      id="predictions"
      title="Over predictions"
      icon={Target}
      bodyClassName="sm:py-3.5"
      className={className}
      action={<StatusBadge tone={actionTone}>{actionLabel}</StatusBadge>}
    >
      {predictionWindow && (
        <p className="mb-2 text-xs font-medium text-muted" aria-live="polite">
          Innings {predictionWindow.innings} · Over {predictionWindow.over}
        </p>
      )}

      {!isFan && (
        <p className="text-sm leading-relaxed text-muted" role="status">
          Sign in with a fan account to submit predictions.
        </p>
      )}

      {isFan && loadStatus === 'loading' && (
        <p className="text-sm text-muted" role="status">Loading your prediction…</p>
      )}

      {isFan && loadStatus === 'error' && (
        <div className="space-y-2" role="alert">
          <p className="flex items-start gap-2 text-sm leading-relaxed text-danger">
            <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{loadError}</span>
          </p>
          <button
            type="button"
            className="btn btn-secondary min-h-10"
            onClick={() => useMatchStore.getState().refreshPredictionData(matchId)}
          >
            <RefreshCw size={14} aria-hidden="true" />
            Retry
          </button>
        </div>
      )}

      {isFan && loadStatus === 'ready' && !predictionWindow && (
        <p className="text-sm text-muted" role="status">
          Waiting for the next prediction window.
        </p>
      )}

      {isFan && submitError && loadStatus === 'ready' && (
        <p className="mb-3 text-sm leading-relaxed text-danger" role="alert">
          {submitError}
        </p>
      )}

      {isFan && loadStatus === 'ready' && displayedPrediction && (
        <div className="space-y-2" aria-live="polite">
          {SETTLED_STATUSES.has(displayedPrediction.status) ? (
            <p className="rounded-lg bg-surface-2 p-3 text-sm leading-relaxed" role="status">
              <strong className={displayedPrediction.bucket === displayedPrediction.actualBucket ? 'text-primary' : 'text-warning'}>
                {displayedPrediction.bucket === displayedPrediction.actualBucket ? 'Correct prediction' : 'Different result'}
              </strong>
              <br />{outcomeText(displayedPrediction)}
            </p>
          ) : displayedPrediction.status === 'void' ? (
            <p className="text-sm leading-relaxed text-warning" role="status">
              {outcomeText(displayedPrediction)}
            </p>
          ) : (
            <p className="text-sm leading-relaxed text-muted" role="status">
              Your pick: <strong className="text-primary">{displayedPrediction.bucket} runs</strong>.
              {predictionWindow?.open
                ? ' Results at the end of the over.'
                : ' Over in progress · Predictions locked.'}
            </p>
          )}
        </div>
      )}

      {isFan && loadStatus === 'ready' && !displayedPrediction &&
        predictionWindow && !predictionWindow.open && (
          <p className="flex items-start gap-2 text-sm leading-relaxed text-muted" role="status">
            <LockKeyhole size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>Over in progress · Predictions locked</span>
          </p>
        )}

      {isFan && loadStatus === 'ready' && previousSettledPrediction && !currentPrediction && (
        <p className="mb-3 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs leading-relaxed text-muted" role="status">
          {outcomeText(previousSettledPrediction)}
        </p>
      )}

      {isFan && loadStatus === 'ready' && predictionWindow?.open && !currentPrediction && (
        <form onSubmit={handleSubmit}>
          <fieldset disabled={!canSubmit} aria-describedby="prediction-help">
            <legend className="mb-2 text-xs font-semibold text-muted">
              Runs in this over
            </legend>
            <div className="grid grid-cols-3 gap-2">
              {BUCKETS.map((bucket) => {
                const selected = selectedBucket === bucket
                return (
                  <label
                    key={bucket}
                    className={`min-w-0 cursor-pointer rounded-lg border px-2 py-2.5 text-center transition-colors focus-within:ring-2 focus-within:ring-primary ${
                      selected
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-line bg-surface-2 hover:border-primary/50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="prediction-bucket"
                      value={bucket}
                      checked={selected}
                      onChange={() => setSelectedBucket(bucket)}
                      className="sr-only"
                      aria-label={`Predict ${bucket} runs`}
                    />
                    <span className="font-display text-sm font-bold">{bucket}</span>
                  </label>
                )
              })}
            </div>
            <p id="prediction-help" className="mt-2 text-xs text-muted">
              Include extras in your total.
            </p>
          </fieldset>

          <button
            type="submit"
            className="btn btn-primary mt-3 flex min-h-11 w-full items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!canSubmit || !selectedBucket}
          >
            {isSubmitting ? (
              <>
                <Clock3 size={15} aria-hidden="true" />
                Submitting…
              </>
            ) : 'Submit prediction'}
          </button>
        </form>
      )}
    </SectionCard>
  )
}
