from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, Response
from pydantic import BaseModel

from app.api.deps import CurrentUser, ScopeDep, SessionDep
from app.core.config import get_settings
from app.core.rate_limit import rate_limit
from app.models import Organization, User
from app.schemas.auth import AuthResponse, LoginRequest, OrganizationOut, RegisterRequest, UserOut
from app.services.auth import AuthService

router = APIRouter(prefix="/auth", tags=["auth"])

REFRESH_COOKIE = "cw_refresh"
COOKIE_PATH = "/api/v1/auth"


class MeResponse(BaseModel):
    user: UserOut
    organization: OrganizationOut


def _set_refresh_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        REFRESH_COOKIE,
        token,
        max_age=settings.refresh_token_days * 86400,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
        path=COOKIE_PATH,
    )


async def _signed_in(
    service: AuthService, response: Response, user: User, organization: Organization
) -> AuthResponse:
    access_token, refresh_token = await service.issue_tokens(user)
    _set_refresh_cookie(response, refresh_token)
    return AuthResponse(
        access_token=access_token,
        user=UserOut.model_validate(user),
        organization=OrganizationOut.model_validate(organization),
    )


@router.post(
    "/register",
    response_model=AuthResponse,
    status_code=201,
    dependencies=[Depends(rate_limit("register", 10, 3600))],
)
async def register(data: RegisterRequest, response: Response, session: SessionDep) -> AuthResponse:
    service = AuthService(session)
    user, organization = await service.register(data)
    return await _signed_in(service, response, user, organization)


@router.post("/login", response_model=AuthResponse, dependencies=[Depends(rate_limit("login", 10, 60))])
async def login(data: LoginRequest, response: Response, session: SessionDep) -> AuthResponse:
    service = AuthService(session)
    user, organization = await service.login(data.email, data.password)
    return await _signed_in(service, response, user, organization)


@router.post("/refresh", response_model=AuthResponse)
async def refresh(
    response: Response, session: SessionDep, cw_refresh: Annotated[str | None, Cookie()] = None
) -> AuthResponse:
    service = AuthService(session)
    user, organization = await service.rotate(cw_refresh)
    return await _signed_in(service, response, user, organization)


@router.post("/logout", status_code=204)
async def logout(
    response: Response, session: SessionDep, cw_refresh: Annotated[str | None, Cookie()] = None
) -> None:
    await AuthService(session).logout(cw_refresh)
    response.delete_cookie(REFRESH_COOKIE, path=COOKIE_PATH)


@router.get("/me", response_model=MeResponse)
async def me(user: CurrentUser, scope: ScopeDep) -> MeResponse:
    return MeResponse(
        user=UserOut.model_validate(user), organization=OrganizationOut.model_validate(scope.organization)
    )
