'use client'

// Standalone ask_user prompt rendered outside the tool-call card flow (used by
// the chat input area when the agent is waiting). Same skip semantics as the
// cards via ask-user-skip.

import { useState, useId } from 'react'
import {
  HiOutlineCheck,
  HiOutlinePaperAirplane,
  HiOutlineQuestionMarkCircle
} from 'react-icons/hi'
import { cn } from './utils'
import { ASK_USER_SKIP_ANSWER, SkipButton } from './ask-user-skip'
import type { PendingAskUser } from './types'

interface ChatAskUserProps {
  askUser: PendingAskUser
  onResponse: (answer: string | string[]) => void
  className?: string
}

export function ChatAskUser({ askUser, onResponse, className }: ChatAskUserProps) {
  const selectionHintId = useId()
  const { multi_select, input_type, fields } = askUser
  const question = typeof askUser.question === 'string' ? askUser.question : ''
  const options = Array.isArray(askUser.options) ? askUser.options : []
  const [selected, setSelected] = useState<string[]>([])
  const [textInput, setTextInput] = useState('')
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({})
  const hasOptions = options.length > 0
  // input_type is the real signal; the phrase match is the fallback for agents that
  // ask in prose without setting it. It only ever matched Chinese phrasing, so an
  // agent asking "your username and password" in English got a plain text box
  // instead of a credential form — no password masking, no autocomplete.
  const asksForCredentials = /账号[和或]密码|user\s?name and password|username and password|用户名[和或]密码/i
  const isCredentialPrompt = input_type === 'credentials' || asksForCredentials.test(question)
  const formFields = fields && fields.length > 0
    ? fields
    : isCredentialPrompt
      ? [
          { name: 'username', label: 'Username', type: 'text' as const, required: true, autocomplete: 'username' },
          { name: 'password', label: 'Password', type: 'password' as const, required: true, autocomplete: 'current-password' },
        ]
      : []
  const hasFieldForm = formFields.length > 0
  const hasMissingRequiredField = formFields.some(field => field.required && !fieldValues[field.name]?.trim())

  const handleOptionClick = (option: string) => {
    if (multi_select) {
      setSelected(prev =>
        prev.includes(option)
          ? prev.filter(o => o !== option)
          : [...prev, option]
      )
    } else {
      onResponse(option)
    }
  }

  const sendText = () => {
    if (textInput.trim()) onResponse(textInput.trim())
  }

  const handleFieldSubmit = () => {
    if (hasMissingRequiredField) return

    const answer = formFields.reduce<Record<string, string>>((acc, field) => {
      acc[field.name] = fieldValues[field.name]?.trim() || ''
      return acc
    }, {})
    onResponse(JSON.stringify(answer))
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      if (hasFieldForm) {
        handleFieldSubmit()
      } else {
        sendText()
      }
    }
  }

  return (
    <div className={cn(
      'mx-4 mb-5 max-w-xl overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-sm animate-in fade-in slide-in-from-bottom-3 duration-500',
      className
    )}>
      {/* Header-like question area */}
      <div className="border-b border-neutral-100 px-4 py-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-neutral-200 bg-neutral-50">
            <HiOutlineQuestionMarkCircle className="h-4 w-4 text-neutral-500" />
          </div>
          <p className="min-w-0 text-sm font-medium leading-6 text-neutral-800">{question}</p>
        </div>
      </div>

      {/* Input area */}
      <div className="space-y-4 p-4">
        {hasFieldForm ? (
          <div className="space-y-3">
            {formFields.map(field => (
              <label key={field.name} className="block space-y-1.5">
                <span className="text-xs font-medium text-neutral-600">{field.label}</span>
                <input
                  type={field.type === 'password' ? 'password' : 'text'}
                  value={fieldValues[field.name] || ''}
                  onChange={(e) => setFieldValues(prev => ({ ...prev, [field.name]: e.target.value }))}
                  onKeyDown={handleKeyDown}
                  placeholder={field.placeholder || field.label}
                  autoComplete={field.autocomplete}
                  className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2.5 text-sm text-neutral-900 transition placeholder:text-neutral-400 focus-visible:border-neutral-400 focus-visible:ring-3 focus-visible:ring-neutral-900/5"
                  autoFocus={field.name === formFields[0]?.name}
                />
              </label>
            ))}

            <div className="flex justify-end pt-1">
              <button
                onClick={handleFieldSubmit}
                disabled={hasMissingRequiredField}
                className="flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-neutral-800 disabled:bg-neutral-200 disabled:text-neutral-400 active:scale-95"
              >
                <HiOutlinePaperAirplane className="w-4 h-4 rotate-90" />
                Submit
              </button>
            </div>
          </div>
        ) : hasOptions && (
          <div className="space-y-1.5">
            <div className="grid grid-cols-1 gap-1.5">
              <p id={selectionHintId} className="px-1 pb-1 text-xs text-neutral-600">{multi_select ? 'Choose one or more, or skip this question.' : 'Selecting an option sends it immediately.'}</p>
              {options.map((option, idx) => {
                const isSelected = selected.includes(option)
                return (
                  <button
                    key={idx}
                    type="button"
                    aria-pressed={multi_select ? isSelected : undefined}
                    aria-describedby={selectionHintId}
                    onClick={() => handleOptionClick(option)}
                    className={cn(
                      'group flex w-full items-center gap-3 rounded-md border px-3 py-2.5 text-left text-sm transition duration-200',
                      isSelected
                        ? 'border-neutral-300 bg-neutral-50 text-neutral-900'
                        : 'border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300 hover:text-neutral-900'
                    )}
                  >
                    <span className="shrink-0">
                      {multi_select ? (
                        isSelected ? (
                          <HiOutlineCheck aria-hidden className="h-5 w-5 rounded bg-neutral-900 p-0.5 text-white" />
                        ) : (
                          <span className="block h-5 w-5 rounded border-2 border-neutral-500 transition-colors group-hover:border-neutral-800" />
                        )
                      ) : (
                        <span className="block h-5 w-5 rounded-full border-2 border-neutral-500 transition-colors group-hover:border-neutral-800" />
                      )}
                    </span>
                    <span className={cn("min-w-0 [overflow-wrap:anywhere]", isSelected ? 'font-bold' : 'font-medium')}>
                      {option}
                    </span>
                  </button>
                )
              })}
            </div>

            {multi_select && (
              <div className="mt-4 flex flex-wrap gap-2 items-center justify-between border-t border-neutral-100 px-1 pt-4">
                <span className="text-xs font-medium text-neutral-600">
                  {selected.length === 0
                    ? "Select options"
                    : `${selected.length} selected`}
                </span>
                <button
                  type="button"
                  onClick={() => onResponse(selected)}
                  disabled={selected.length === 0}
                  className="flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-neutral-800 disabled:bg-neutral-200 disabled:text-neutral-400 active:scale-95"
                >
                  <HiOutlineCheck className="w-4 h-4" />
                  Send selection
                </button>
              </div>
            )}
          </div>
        )}

        {/* Input Fallback */}
        {!hasFieldForm && (
        <div className="space-y-3 pt-1">
          {hasOptions && (
            <div className="flex items-center gap-2 px-1">
              <div className="h-px flex-1 bg-neutral-100" />
              <span className="text-xs font-medium text-neutral-600">Or write an answer</span>
              <div className="h-px flex-1 bg-neutral-100" />
            </div>
          )}

          <div className="flex gap-2 rounded-md border border-neutral-200 bg-white p-1.5 transition focus-within:border-neutral-400 focus-within:ring-3 focus-within:ring-neutral-900/5">
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={hasOptions ? "Custom answer..." : "Type your answer..."}
              aria-label="Written answer"
              className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus-visible:outline-none"
              autoFocus={!hasOptions}
            />
            <button
              type="button"
              aria-label="Send custom answer"
              onClick={sendText}
              disabled={!textInput.trim()}
              className="flex h-10 w-10 items-center justify-center rounded-md bg-neutral-900 text-white transition hover:bg-neutral-800 disabled:bg-neutral-200 disabled:text-neutral-400 active:scale-90"
            >
              <HiOutlinePaperAirplane className="w-5 h-5 rotate-90" />
            </button>
          </div>
        </div>
        )}

        <SkipButton onSkip={() => onResponse(ASK_USER_SKIP_ANSWER)} />
      </div>
    </div>
  )
}
