// Purpose: regressions for how the API exception handler treats cancellations.
// Main tests: a request the client abandoned is handled quietly (debug log, 499, no problem body, no error log);
// a cancellation the client did not cause, such as an internal timeout, still answers 500 and logs an error.

using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using ParishLife.Api.Middleware;
using Xunit;

namespace ParishLife.UnitTests;

public class AbandonedRequestTests
{
    [Theory]
    [InlineData(typeof(TaskCanceledException))]
    [InlineData(typeof(OperationCanceledException))]
    [InlineData(typeof(IOException))]
    public async Task A_request_the_client_abandoned_is_logged_at_debug_and_answered_499(Type failure)
    {
        var (handler, logs, problems) = Create();
        using var aborted = new CancellationTokenSource();
        await aborted.CancelAsync();
        var context = new DefaultHttpContext { RequestAborted = aborted.Token };

        Assert.True(await handler.TryHandleAsync(context, (Exception)Activator.CreateInstance(failure)!, default));

        Assert.Equal(StatusCodes.Status499ClientClosedRequest, context.Response.StatusCode);
        Assert.Equal(0, problems.Writes);
        Assert.DoesNotContain(logs.Entries, entry => entry.Level >= LogLevel.Warning);
        Assert.Contains(logs.Entries, entry => entry.Level == LogLevel.Debug && entry.Message.Contains(failure.Name, StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_timeout_the_client_did_not_cause_stays_an_error()
    {
        var (handler, logs, problems) = Create();
        var context = new DefaultHttpContext();

        await handler.TryHandleAsync(context, new TaskCanceledException("timed out"), default);

        Assert.Equal(StatusCodes.Status500InternalServerError, context.Response.StatusCode);
        Assert.Equal(1, problems.Writes);
        Assert.Contains(logs.Entries, entry => entry.Level == LogLevel.Error && entry.Message.Contains(nameof(TaskCanceledException), StringComparison.Ordinal));
    }

    private static (ApiExceptionHandler Handler, CapturedLogs Logs, CountingProblems Problems) Create()
    {
        var logs = new CapturedLogs();
        var problems = new CountingProblems();
        var handler = new ApiExceptionHandler(problems, new LoggerFactory([logs]).CreateLogger<ApiExceptionHandler>());
        return (handler, logs, problems);
    }

    private sealed class CountingProblems : IProblemDetailsService
    {
        public int Writes { get; private set; }

        public ValueTask WriteAsync(ProblemDetailsContext context)
        {
            Writes++;
            return ValueTask.CompletedTask;
        }

        public ValueTask<bool> TryWriteAsync(ProblemDetailsContext context)
        {
            Writes++;
            return ValueTask.FromResult(true);
        }
    }

    private sealed class CapturedLogs : ILoggerProvider
    {
        public System.Collections.Concurrent.ConcurrentQueue<(LogLevel Level, string Message)> Entries { get; } = new();

        public ILogger CreateLogger(string categoryName) => new Logger(this);

        public void Dispose()
        {
        }

        private sealed class Logger(CapturedLogs owner) : ILogger
        {
            public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

            public bool IsEnabled(LogLevel logLevel) => true;

            public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
                => owner.Entries.Enqueue((logLevel, formatter(state, exception)));
        }
    }
}
